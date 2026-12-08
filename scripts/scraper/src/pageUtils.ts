import { errors, type Page, type Response } from "playwright";

export interface PageLink {
  href: string;
  text: string;
}

const FIRST_ATTEMPT_TIMEOUT_MS = 25_000;
const RETRY_TIMEOUT_MS = 45_000;

// Frames that never contain a menu — skip them to save time.
const IGNORED_FRAME_HOSTS =
  /(google|gstatic|doubleclick|facebook|instagram|youtube|vimeo|recaptcha|hcaptcha|twitter|tiktok|hotjar|stripe)\./i;
const MAX_FRAMES = 6;

// ─── Error helpers ────────────────────────────────────────────────────────────

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isContextDestroyed(err: unknown): boolean {
  return /Execution context was destroyed|Target page, context or browser has been closed|frame was detached/i.test(
    errorMessage(err),
  );
}

// page.goto on a URL served as a file download (PDF menus without a .pdf
// extension) throws instead of returning a response.
export function isDownloadError(err: unknown): boolean {
  return /Download is starting|net::ERR_ABORTED/i.test(errorMessage(err));
}

// Run a page-level read; if the page redirects or reloads mid-read (JS redirects,
// cookie walls) wait for the new document and try again.
export async function withNavigationRetry<T>(
  page: Page,
  fn: () => Promise<T>,
  attempts = 3,
): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i >= attempts || !isContextDestroyed(err)) throw err;
      await page.waitForLoadState("domcontentloaded", { timeout: 10_000 }).catch(() => {});
    }
  }
}

// ─── Navigation ───────────────────────────────────────────────────────────────

// Waiting for "networkidle" or "load" times out on sites with chat widgets,
// analytics beacons or video backgrounds. Wait only for the DOM, retry once with
// a longer timeout, and let settlePage() handle late-rendering content.
export async function gotoResilient(page: Page, url: string): Promise<Response | null> {
  try {
    return await page.goto(url, { waitUntil: "domcontentloaded", timeout: FIRST_ATTEMPT_TIMEOUT_MS });
  } catch (err) {
    if (!(err instanceof errors.TimeoutError)) throw err;
  }

  const response = await page.goto(url, { waitUntil: "commit", timeout: RETRY_TIMEOUT_MS });
  await page.waitForLoadState("domcontentloaded", { timeout: 20_000 }).catch(() => {});
  return response;
}

// Scroll through the page so lazy-loaded sections render (Wix, Squarespace and
// most menu widgets load on scroll), then wait until the visible text stops
// growing. Bounded to ~10s so a page with an endless feed cannot stall a worker.
export async function settlePage(page: Page): Promise<void> {
  await withNavigationRetry(page, () =>
    page.evaluate(async () => {
      const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
      const step = window.innerHeight || 800;
      for (let i = 0; i < 12; i++) {
        const before = window.scrollY;
        window.scrollBy(0, step);
        await sleep(300);
        if (window.scrollY === before) break; // reached the bottom
      }
      window.scrollTo(0, 0);
    }),
  ).catch(() => {});

  let lastLength = -1;
  for (let i = 0; i < 8; i++) {
    const length = await visibleTextLength(page);
    if (length === lastLength && length > 0) return;
    lastLength = length;
    await page.waitForTimeout(750);
  }
}

// ─── Reading the page ─────────────────────────────────────────────────────────

async function visibleTextLength(page: Page): Promise<number> {
  return withNavigationRetry(page, () =>
    page.evaluate(() => (document.body?.innerText ?? "").replace(/\s+/g, " ").trim().length),
  ).catch(() => 0);
}

function readableFrames(page: Page) {
  return page
    .frames()
    .filter((f) => f !== page.mainFrame())
    .filter((f) => {
      const url = f.url();
      return url.startsWith("http") && !IGNORED_FRAME_HOSTS.test(url);
    })
    .slice(0, MAX_FRAMES);
}

// Visible text of the page plus its embedded frames (Toast, BentoBox, Popmenu
// and others render menus inside an iframe).
export async function combinedTextLength(page: Page): Promise<number> {
  let total = await visibleTextLength(page);
  for (const frame of readableFrames(page)) {
    total += await frame
      .evaluate(() => (document.body?.innerText ?? "").replace(/\s+/g, " ").trim().length)
      .catch(() => 0);
  }
  return total;
}

// Visible text of the page plus its embedded frames.
export async function combinedText(page: Page): Promise<string> {
  const parts = [
    await withNavigationRetry(page, () => page.evaluate(() => document.body?.innerText ?? "")).catch(() => ""),
  ];
  for (const frame of readableFrames(page)) {
    parts.push(await frame.evaluate(() => document.body?.innerText ?? "").catch(() => ""));
  }
  return parts.join("\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

// Page HTML with each embedded frame's body appended, so the HTML classifier
// sees menus that live inside iframes.
export async function combinedHtml(page: Page): Promise<string> {
  const html = await withNavigationRetry(page, () => page.content());
  const frameBodies: string[] = [];

  for (const frame of readableFrames(page)) {
    const body = await frame.evaluate(() => document.body?.innerHTML ?? "").catch(() => "");
    if (body.trim()) frameBodies.push(`<section data-frame-src="${frame.url()}">${body}</section>`);
  }

  if (frameBodies.length === 0) return html;
  const extra = frameBodies.join("\n");
  return html.includes("</body>") ? html.replace("</body>", `${extra}</body>`) : html + extra;
}

// Collect links using the raw href attribute resolved against the document base.
// Reading `a.href` directly breaks on <a> inside SVGs, where href is an
// SVGAnimatedString object rather than a string.
export async function collectLinks(page: Page): Promise<PageLink[]> {
  return withNavigationRetry(page, () =>
    page.$$eval("a[href]", (anchors) =>
      anchors.flatMap((a) => {
        const raw = a.getAttribute("href")?.trim() ?? "";
        if (!raw || /^(?:javascript|mailto|tel|sms):/i.test(raw) || raw.startsWith("#")) return [];
        try {
          const href = new URL(raw, document.baseURI).href;
          return [{ href, text: (a.textContent ?? "").replace(/\s+/g, " ").trim() }];
        } catch {
          return [];
        }
      }),
    ),
  );
}

// Screenshots of the top of the page in viewport-sized tiles, for menus that are
// images or canvas. Tiles stay under Claude's ~1568px long-edge resize so text
// remains legible.
export async function screenshotTiles(page: Page, maxTiles = 4): Promise<Buffer[]> {
  const viewport = page.viewportSize() ?? { width: 1280, height: 1400 };
  const scrollHeight = await withNavigationRetry(page, () =>
    page.evaluate(() => document.documentElement.scrollHeight),
  ).catch(() => viewport.height);

  const tiles: Buffer[] = [];
  for (let y = 0; y < scrollHeight && tiles.length < maxTiles; y += viewport.height) {
    const height = Math.min(viewport.height, scrollHeight - y);
    if (height < 200) break;
    tiles.push(
      await page.screenshot({
        fullPage: true,
        clip: { x: 0, y, width: viewport.width, height },
        timeout: 15_000,
      }),
    );
  }
  return tiles;
}

// ─── Bot protection ───────────────────────────────────────────────────────────

// Wording of real challenge/denial pages only. Bare "captcha" is deliberately
// absent: normal small sites say "This site is protected by reCAPTCHA".
const BLOCK_PAGE_TEXT =
  /access denied|error 15|attention required|just a moment\.\.\.|checking your browser|verify(?:ing)? you are (?:a )?human|are you a robot|complete the security check|press (?:&|and) hold|request blocked|403 forbidden|incapsula incident/i;

export class BlockedError extends Error {}

// Bot walls (Cloudflare, Imperva, Akamai) return a short challenge page. Fail
// fast as "blocked" instead of classifying — or paying Claude to read — it.
export async function assertNotBlocked(page: Page, status?: number): Promise<void> {
  if (status === 403 || status === 429 || status === 503) {
    throw new BlockedError(`blocked: HTTP ${status} at ${page.url()}`);
  }
  // A wall replaces the whole page, so only a near-empty main document counts —
  // otherwise a reCAPTCHA widget on a normal page would trip the check. Some
  // walls (Imperva "Error 15") render their message in an iframe after load, so
  // the frames' text is checked too.
  const mainText = await page
    .evaluate(() => `${document.title} ${document.body?.innerText ?? ""}`.trim())
    .catch(() => "");
  if (mainText.length >= 800) return;

  const texts = [mainText];
  for (const frame of page.frames()) {
    if (frame === page.mainFrame()) continue;
    texts.push(await frame.evaluate(() => (document.body?.innerText ?? "").slice(0, 800)).catch(() => ""));
  }
  if (texts.some((t) => BLOCK_PAGE_TEXT.test(t))) {
    throw new BlockedError(`blocked: bot-protection page at ${page.url()}`);
  }
}

// ─── URL helpers ──────────────────────────────────────────────────────────────

// Compare hosts ignoring "www." — http://site.com often redirects to
// https://www.site.com, and a strict hostname match then rejects every menu link.
export function sameSite(a: string, b: string): boolean {
  try {
    const host = (u: string) => new URL(u).hostname.replace(/^www\./i, "").toLowerCase();
    return host(a) === host(b);
  } catch {
    return false;
  }
}

export function looksLikePdfUrl(url: string): boolean {
  return /\.pdf(?:$|[?#])/i.test(url);
}
