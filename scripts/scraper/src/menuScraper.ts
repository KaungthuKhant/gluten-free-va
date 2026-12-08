import { readFile } from "fs/promises";
import { chromium, type BrowserContext, type Page } from "playwright";
import { prisma } from "@gluten-free/db";
import pLimit from "p-limit";
import pdfParse from "pdf-parse";
import { classifyHtml, applyYelpAttributes } from "./gfClassifier.js";
import { classifyWithClaude, hasAnthropicKey, MAX_PDF_BYTES } from "./claudeClassifier.js";
import {
  collectLinks,
  combinedHtml,
  combinedText,
  combinedTextLength,
  errorMessage,
  gotoResilient,
  isDownloadError,
  looksLikePdfUrl,
  sameSite,
  screenshotTiles,
  settlePage,
  assertNotBlocked,
  BlockedError,
  type PageLink,
} from "./pageUtils.js";
import { findChain } from "./chains.js";
import type { ClassifierResult, ScrapeType } from "@gluten-free/types";

const CONCURRENCY = 5;
const REQUEST_DELAY_MS = { min: 1000, max: 3000 };

// Below this much visible text (page + iframes) the page is a splash screen,
// an image menu or an unrendered JS app — worth a screenshot pass with Claude.
const THIN_TEXT_CHARS = 600;

// The regex classifier often finds GF wording ("GF options available", a GF
// legend) without being able to tie it to dish names. Below this many items
// the page text goes to Claude to extract the actual GF/GFO dishes.
const MIN_PAGE_TEXT_FOR_CLAUDE = 200;

// A text PDF with less extractable text than this is probably scanned; send the
// PDF itself so Claude can read the page images.
const MIN_PDF_TEXT_CHARS = 200;

const MAX_PDFS_PER_RESTAURANT = 3;

// Anchors that likely point to a menu page, scored so a real "/menu" link beats
// a generic "Order Online" link that happens to appear first in the DOM.
const MENU_LINK_SCORES: Array<{ pattern: RegExp; inHref: number; inText: number }> = [
  { pattern: /\bmenus?\b/i, inHref: 4, inText: 3 },
  { pattern: /\b(?:food|eat|dinner|lunch|brunch)\b/i, inHref: 2, inText: 2 },
  { pattern: /\border\b/i, inHref: 1, inText: 1 },
];

// Paths to try when the homepage has no recognisable menu link.
const COMMON_MENU_PATHS = ["/menu", "/menus", "/our-menu", "/food", "/food-menu"];

// URL path patterns that indicate a dedicated GF sub-page
// Uses a path-segment boundary so /gluten-free-pasta/ doesn't match
const GF_SUBPAGE_URL_PATTERNS = [/\/gluten[_-]?free(?=\/|$)/i, /\/allergen(?=\/|$)/i];

// Anchor text patterns for a GF menu link (requires explicit menu context)
const GF_SUBPAGE_TEXT_PATTERNS = [
  /\bgluten[- ]free\s+menu\b/i,
  /\bgf\s+menu\b/i,
  /\ballergen\s+(?:menu|info|guide|chart)\b/i,
  /^gluten[- ]free$/i, // standalone "Gluten Free" tab/filter link on a menu page
];

// Social profiles can't be scraped (login walls, ToS) — handled by the review-based
// fallback instead (Phase 4).
const SOCIAL_HOSTS = /(^|\.)(facebook|instagram|linktr|tiktok|twitter|x)\.(com|ee)$/i;

function isSocialUrl(url: string): boolean {
  try {
    return SOCIAL_HOSTS.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

const MENUISH_PDF = /menu|food|dinner|lunch|brunch|breakfast|drink|gluten|allergen|catering/i;

function randomDelay(): Promise<void> {
  const ms =
    Math.floor(Math.random() * (REQUEST_DELAY_MS.max - REQUEST_DELAY_MS.min)) +
    REQUEST_DELAY_MS.min;
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ─── Link selection ───────────────────────────────────────────────────────────

function findMenuUrl(links: PageLink[], pageUrl: string): string | null {
  let best: { href: string; score: number } | null = null;

  for (const link of links) {
    if (link.href === pageUrl || !sameSite(link.href, pageUrl) || looksLikePdfUrl(link.href)) {
      continue;
    }
    let path: string;
    try {
      path = new URL(link.href).pathname;
    } catch {
      continue;
    }
    if (path === "/" || path === "") continue;

    let score = 0;
    for (const { pattern, inHref, inText } of MENU_LINK_SCORES) {
      if (pattern.test(path)) score = Math.max(score, inHref);
      if (pattern.test(link.text)) score = Math.max(score, inText);
    }
    if (score > 0 && (!best || score > best.score)) best = { href: link.href, score };
  }

  return best?.href ?? null;
}

// After landing on a menu page, check whether there is a dedicated GF sub-page
// (e.g. /menus/va/richmond/gluten-free/). URL-pattern matches take priority over
// text-pattern matches so that generic "Gluten Free" body links don't win.
// Delivery marketplaces have site-wide "/gluten-free" category pages listing
// other restaurants — never a GF menu for the restaurant being scraped.
const AGGREGATOR_HOSTS =
  /(^|\.)(grubhub|doordash|ubereats|seamless|postmates|slicelife|menufy|beyondmenu|allmenus|menupages|yelp|tripadvisor|order\.online)\.com$/i;

function isAggregator(url: string): boolean {
  try {
    return AGGREGATOR_HOSTS.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

function findGfMenuUrl(links: PageLink[], menuUrl: string): string | null {
  if (isAggregator(menuUrl)) return null;
  let textMatch: string | null = null;

  for (const link of links) {
    if (link.href === menuUrl || !sameSite(link.href, menuUrl)) continue;
    if (looksLikePdfUrl(link.href)) continue; // PDFs go through the PDF path
    if (GF_SUBPAGE_URL_PATTERNS.some((p) => p.test(link.href))) return link.href;
    if (!textMatch && GF_SUBPAGE_TEXT_PATTERNS.some((p) => p.test(link.text))) {
      textMatch = link.href;
    }
  }

  return textMatch;
}

// PDF menus are often hosted on a CDN (Squarespace, Wix), so off-site PDFs are
// accepted when the link looks menu-related.
function findPdfLinks(links: PageLink[], pageUrl: string): string[] {
  const scored = new Map<string, number>();
  for (const link of links) {
    if (!looksLikePdfUrl(link.href)) continue;
    const menuish = MENUISH_PDF.test(link.href) || MENUISH_PDF.test(link.text);
    if (!menuish && !sameSite(link.href, pageUrl)) continue;
    const label = link.href + " " + link.text;
    const score =
      (menuish ? 2 : 0) +
      (/gluten|allergen/i.test(label) ? 3 : 0) +
      (/\b(?:dinner|lunch|food|full)\b/i.test(label) ? 1 : 0) -
      (/special|event|catering|happy[-_ ]?hour|wine|cocktail|drink|kids|holiday|job|application/i.test(label) ? 2 : 0);
    scored.set(link.href, Math.max(scored.get(link.href) ?? 0, score));
  }
  return [...scored.entries()].sort((a, b) => b[1] - a[1]).map(([href]) => href);
}

async function probeCommonMenuPaths(context: BrowserContext, pageUrl: string): Promise<string | null> {
  for (const path of COMMON_MENU_PATHS) {
    const candidate = new URL(path, pageUrl).href;
    try {
      const res = await context.request.get(candidate, { timeout: 10_000, maxRedirects: 5 });
      const finalPath = new URL(res.url()).pathname;
      const isHtml = (res.headers()["content-type"] ?? "").includes("text/html");
      // A redirect back to the homepage means the path does not exist.
      if (res.ok() && isHtml && finalPath !== "/" && sameSite(res.url(), pageUrl)) {
        return res.url();
      }
    } catch {
      // try the next path
    }
  }
  return null;
}

// ─── PDF handling ─────────────────────────────────────────────────────────────

export async function downloadPdf(context: BrowserContext, url: string): Promise<Buffer | null> {
  const res = await context.request.get(url, { timeout: 30_000 });
  if (!res.ok()) return null;
  const body = await res.body();
  const isPdf =
    (res.headers()["content-type"] ?? "").includes("application/pdf") ||
    body.subarray(0, 5).toString("latin1") === "%PDF-";
  if (!isPdf) return null;
  if (body.length > MAX_PDF_BYTES) {
    throw new Error(`PDF too large (${Math.round(body.length / 1024 / 1024)} MB): ${url}`);
  }
  return body;
}

export async function classifyPdf(pdf: Buffer, restaurantName: string): Promise<ClassifierResult> {
  let text = "";
  try {
    text = (await pdfParse(pdf)).text.trim();
  } catch {
    // Malformed for pdf-parse; Claude may still read it directly.
  }

  // Text PDFs go as text (cheaper); scanned PDFs go as a document so Claude can
  // read the page images.
  return text.length >= MIN_PDF_TEXT_CHARS
    ? classifyWithClaude({ kind: "text", text }, restaurantName)
    : classifyWithClaude({ kind: "pdf", data: pdf }, restaurantName);
}

// ─── Result helpers ───────────────────────────────────────────────────────────

export function foundGf(r: ClassifierResult | null): boolean {
  return Boolean(r && (r.hasGlutenFree || r.hasGlutenFreeOption));
}

export function mergeResults(a: ClassifierResult | null, b: ClassifierResult): ClassifierResult {
  if (!a) return b;
  const seen = new Set(a.items.map((i) => i.name.toLowerCase()));
  // Keep only summaries from sources that found GF when any did — otherwise a
  // hub page's "this is not a menu" note gets glued onto the real answer.
  const withGf = [a, b].filter(foundGf);
  const summaries = (withGf.length > 0 ? withGf : [a, b])
    .map((r) => r.allergenSummary)
    .filter(Boolean);
  return {
    hasGlutenFree: a.hasGlutenFree || b.hasGlutenFree,
    hasGlutenFreeOption: a.hasGlutenFreeOption || b.hasGlutenFreeOption,
    confidence: Math.max(a.confidence, b.confidence),
    source: a.source,
    ...(summaries.length > 0 && { allergenSummary: summaries.join(" ") }),
    items: [...a.items, ...b.items.filter((i) => !seen.has(i.name.toLowerCase()))],
  };
}

// ─── Per-restaurant scrape ────────────────────────────────────────────────────

interface ScrapeOutcome {
  result: ClassifierResult;
  urlScraped: string;
  scrapeType: ScrapeType;
  notes: string[];
}

async function classifyRestaurantSite(
  page: Page,
  context: BrowserContext,
  restaurantName: string,
  websiteUrl: string,
): Promise<ScrapeOutcome> {
  const notes: string[] = [];
  const claudeAvailable = hasAnthropicKey();

  const homeResponse = await gotoResilient(page, websiteUrl);
  await assertNotBlocked(page, homeResponse?.status());
  await settlePage(page);
  await assertNotBlocked(page);

  // Use the post-redirect URL: http://site.com → https://www.site.com is common.
  const homeUrl = page.url();
  const homeLinks = await collectLinks(page);
  const pdfCandidates = findPdfLinks(homeLinks, homeUrl);

  let menuUrl = findMenuUrl(homeLinks, homeUrl);
  if (!menuUrl) {
    menuUrl = await probeCommonMenuPaths(context, homeUrl);
    if (menuUrl) notes.push(`menu found by path probe: ${menuUrl}`);
  }

  let result: ClassifierResult | null = null;
  let urlScraped = homeUrl;
  let scrapeType: ScrapeType = "homepage";

  // ── HTML menu page ──
  if (menuUrl) {
    let menuIsDownload = false;
    try {
      const res = await gotoResilient(page, menuUrl);
      const contentType = res?.headers()["content-type"] ?? "";
      menuIsDownload = contentType.includes("application/pdf");
      if (!menuIsDownload) await assertNotBlocked(page, res?.status());
    } catch (err) {
      if (!isDownloadError(err)) throw err;
      menuIsDownload = true;
    }

    if (menuIsDownload) {
      // The "menu" link is a PDF served without a .pdf extension.
      pdfCandidates.unshift(menuUrl);
      await gotoResilient(page, homeUrl);
      await settlePage(page);
    } else {
      await settlePage(page);
      await assertNotBlocked(page);
      urlScraped = page.url();
      scrapeType = "menu_page";

      const menuLinks = await collectLinks(page);
      for (const pdf of findPdfLinks(menuLinks, urlScraped)) {
        if (!pdfCandidates.includes(pdf)) pdfCandidates.push(pdf);
      }

      let isGfSubPage = false;
      const gfSubPageUrl = findGfMenuUrl(menuLinks, urlScraped);
      if (gfSubPageUrl) {
        try {
          await gotoResilient(page, gfSubPageUrl);
          await assertNotBlocked(page);
          await settlePage(page);
          urlScraped = page.url();
          isGfSubPage = true;
        } catch (err) {
          if (!isDownloadError(err)) throw err;
          // GF "page" is a PDF without a .pdf extension — try it first.
          pdfCandidates.unshift(gfSubPageUrl);
          await gotoResilient(page, urlScraped);
          await settlePage(page);
        }
      }

      result = classifyHtml(await combinedHtml(page), { pageIsGlutenFreeMenu: isGfSubPage });
    }
  }

  // No menu page (or it was a PDF): classify the homepage HTML.
  if (!result) {
    result = classifyHtml(await combinedHtml(page));
  }

  // ── GF wording found but no dishes: let Claude read the page text ──
  // Claude's result replaces the regex one: its items carry verbatim evidence,
  // and when it finds the "gluten-free" hit wasn't about the food (a GF bakery
  // ad, "we can't guarantee gluten-free"), the regex flag shouldn't stand either.
  if (foundGf(result) && result.items.length === 0) {
    if (!claudeAvailable) {
      notes.push("GF wording without item names — item extraction needs ANTHROPIC_API_KEY");
    } else {
      try {
        const text = await combinedText(page);
        if (text.length >= MIN_PAGE_TEXT_FOR_CLAUDE) {
          result = await classifyWithClaude({ kind: "text", text }, restaurantName);
          notes.push(`items extracted by Claude from page text (${result.items.length})`);
        }
      } catch (err) {
        notes.push(`Claude item extraction failed: ${errorMessage(err)}`);
      }
    }
  }

  // ── PDF menus (also when GF was found but no dishes could be named) ──
  if ((!foundGf(result) || result.items.length === 0) && pdfCandidates.length > 0) {
    if (!claudeAvailable) {
      notes.push(`${pdfCandidates.length} PDF menu(s) skipped: ANTHROPIC_API_KEY not set`);
    } else {
      for (const pdfUrl of pdfCandidates.slice(0, MAX_PDFS_PER_RESTAURANT)) {
        try {
          const pdf = await downloadPdf(context, pdfUrl);
          if (!pdf) {
            notes.push(`not a PDF: ${pdfUrl}`);
            continue;
          }
          result = mergeResults(result, await classifyPdf(pdf, restaurantName));
          urlScraped = pdfUrl;
          scrapeType = "pdf_menu";
        } catch (err) {
          notes.push(`PDF failed (${pdfUrl}): ${errorMessage(err)}`);
        }
      }
    }
  }

  // ── Screenshot fallback for image menus and unrendered pages ──
  if (!foundGf(result) && scrapeType !== "pdf_menu") {
    const textLength = await combinedTextLength(page);
    if (textLength < THIN_TEXT_CHARS) {
      if (!claudeAvailable) {
        notes.push(`thin page (${textLength} chars) — screenshot fallback needs ANTHROPIC_API_KEY`);
      } else {
        try {
          const tiles = await screenshotTiles(page);
          if (tiles.length > 0) {
            result = mergeResults(
              result,
              await classifyWithClaude({ kind: "images", pngs: tiles }, restaurantName),
            );
            urlScraped = page.url();
            scrapeType = "screenshot";
          }
        } catch (err) {
          notes.push(`screenshot classification failed: ${errorMessage(err)}`);
        }
      }
    }
  }

  return { result, urlScraped, scrapeType, notes };
}

async function scrapeRestaurant(
  restaurantId: string,
  restaurantName: string,
  websiteUrl: string,
): Promise<void> {
  const started = Date.now();
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
      "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    viewport: { width: 1280, height: 1400 },
  });
  const page = await context.newPage();

  let status: "success" | "failed" | "blocked" | "timeout" = "failed";
  let detail = "";

  try {
    const { result, urlScraped, scrapeType, notes } = await classifyRestaurantSite(
      page,
      context,
      restaurantName,
      websiteUrl,
    );

    const restaurant = await prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { yelpBusinessId: true },
    });

    // Apply Yelp fallback if scraping found nothing
    const finalResult =
      !foundGf(result) && restaurant?.yelpBusinessId
        ? applyYelpAttributes(result, undefined) // Yelp attributes fetched separately in discovery
        : result;

    await prisma.$transaction(async (tx) => {
      await tx.restaurant.update({
        where: { id: restaurantId },
        data: {
          hasGlutenFree: finalResult.hasGlutenFree,
          hasGlutenFreeOption: finalResult.hasGlutenFreeOption,
          gfConfidence: finalResult.confidence,
          gfSource: finalResult.source,
          allergenSummary: finalResult.allergenSummary ?? null,
          scrapeStatus: "scraped",
          lastScrapedAt: new Date(),
        },
      });

      // Delete old menu items before inserting fresh ones
      await tx.menuItem.deleteMany({ where: { restaurantId } });

      if (finalResult.items.length > 0) {
        await tx.menuItem.createMany({
          data: finalResult.items.map((item) => ({
            restaurantId,
            name: item.name.slice(0, 255),
            section: item.section,
            isGlutenFree: item.isGlutenFree,
            isGlutenFreeOption: item.isGlutenFreeOption,
            rawText: item.rawText.slice(0, 500),
          })),
          skipDuplicates: true,
        });
      }

      await tx.scrapeLog.create({
        data: {
          restaurantId,
          scrapeType,
          urlScraped,
          status: "success",
          itemsFound: finalResult.items.length,
          gfItemsFound: finalResult.items.filter((i) => i.isGlutenFree).length,
          // Non-fatal problems (skipped PDFs, failed fallbacks) are kept for auditing.
          errorMessage: notes.length > 0 ? notes.join(" | ").slice(0, 2000) : null,
          durationMs: Date.now() - started,
        },
      });
    });

    status = "success";
    const gf = finalResult.hasGlutenFree ? "GF" : finalResult.hasGlutenFreeOption ? "GFO" : "none";
    detail = `${scrapeType}, ${gf}, ${finalResult.items.length} items`;
  } catch (err: unknown) {
    const message = errorMessage(err);
    detail = message.split("\n")[0] ?? message;

    if (err instanceof BlockedError || /\b403\b|blocked/i.test(message)) status = "blocked";
    else if (/timeout/i.test(message)) status = "timeout";

    await prisma.restaurant.update({
      where: { id: restaurantId },
      data: { scrapeStatus: "failed" },
    });

    await prisma.scrapeLog.create({
      data: {
        restaurantId,
        scrapeType: "menu_page",
        urlScraped: websiteUrl,
        status,
        errorMessage: message.slice(0, 2000),
        durationMs: Date.now() - started,
      },
    });
  } finally {
    await context.close();
    await browser.close();
  }

  const icon = status === "success" ? "✓" : "✗";
  console.log(`  ${icon} [${status}] ${restaurantName} — ${websiteUrl} (${detail})`);
}

// ─── Stage entry point ────────────────────────────────────────────────────────

export interface MenuScraperOptions {
  // Also re-scrape restaurants whose last scrape failed.
  retryFailed?: boolean;
  // Scrape exactly these restaurant IDs (one per line), whatever their status.
  idsFile?: string;
  limit?: number;
}

async function selectRestaurants(opts: MenuScraperOptions) {
  const select = { id: true, name: true, websiteUrl: true } as const;

  if (opts.idsFile) {
    const ids = (await readFile(opts.idsFile, "utf8"))
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    return prisma.restaurant.findMany({
      where: { id: { in: ids }, websiteUrl: { not: null } },
      select,
      ...(opts.limit && { take: opts.limit }),
    });
  }

  return prisma.restaurant.findMany({
    where: {
      scrapeStatus: { in: opts.retryFailed ? ["pending", "failed"] : ["pending"] },
      websiteUrl: { not: null },
    },
    select,
    ...(opts.limit && { take: opts.limit }),
  });
}

export async function runMenuScraper(opts: MenuScraperOptions = {}): Promise<void> {
  const selected = await selectRestaurants(opts);
  const social = selected.filter((r) => isSocialUrl(r.websiteUrl!));
  // Chain store-locator pages have no menu; the chains stage handles them per brand.
  const chains = selected.filter((r) => findChain(r.websiteUrl));
  const restaurants = selected.filter((r) => !isSocialUrl(r.websiteUrl!) && !findChain(r.websiteUrl));
  if (social.length > 0) {
    console.log(`Skipping ${social.length} restaurant(s) whose website is a social media profile.`);
  }
  if (chains.length > 0) {
    console.log(`Skipping ${chains.length} chain location(s) — handled by the chains stage.`);
  }

  if (restaurants.length === 0) {
    console.log("No restaurants to scrape.");
    return;
  }

  console.log(`Stage 2: Scraping menus for ${restaurants.length} restaurants...`);
  if (!hasAnthropicKey()) {
    console.log("  ⚠ ANTHROPIC_API_KEY not set — PDF menus and screenshot fallback are disabled.");
  }

  const limit = pLimit(CONCURRENCY);

  await Promise.all(
    restaurants.map((r) =>
      limit(async () => {
        await randomDelay();
        await scrapeRestaurant(r.id, r.name, r.websiteUrl!);
      }),
    ),
  );

  const ids = restaurants.map((r) => r.id);
  const [byStatus, withGf] = await Promise.all([
    prisma.restaurant.groupBy({
      by: ["scrapeStatus"],
      where: { id: { in: ids } },
      _count: { id: true },
    }),
    prisma.restaurant.count({
      where: { id: { in: ids }, OR: [{ hasGlutenFree: true }, { hasGlutenFreeOption: true }] },
    }),
  ]);

  console.log("\n✓ Stage 2 complete (this run):");
  for (const row of byStatus) {
    console.log(`  ${row.scrapeStatus}: ${row._count.id}`);
  }
  console.log(`  with GF/GFO: ${withGf}`);
}
