import { chromium, type BrowserContext } from "playwright";
import pLimit from "p-limit";
import { prisma } from "@gluten-free/db";
import type { ClassifierResult } from "@gluten-free/types";
import { CHAINS, findChain, type ChainConfig } from "./chains.js";
import { classifyAllergenChart, classifyWithClaude, hasAnthropicKey, MAX_TEXT_CHARS } from "./claudeClassifier.js";
import { classifyPdf, downloadPdf, foundGf, mergeResults } from "./menuScraper.js";
import {
  assertNotBlocked,
  collectLinks,
  combinedText,
  errorMessage,
  gotoResilient,
  isDownloadError,
  looksLikePdfUrl,
  sameSite,
  settlePage,
  type PageLink,
} from "./pageUtils.js";

const BRAND_CONCURRENCY = 3;

// At most this many guide pages/PDFs are sent to Claude per brand.
const MAX_SOURCES_PER_BRAND = 6;

// Sources re-read as allergen charts when no explicit GF wording was found.
const MAX_CHART_SOURCES_PER_BRAND = 3;

export interface ChainStageOptions {
  // Skip brands whose locations already have GF data from a chain guide/chart.
  onlyUnresolved?: boolean;
}

// "explicit": items the chain labels gluten-free (classifyWithClaude).
// "chart": items with no wheat/gluten mark in an allergen matrix (classifyAllergenChart).
type ReadMode = "explicit" | "chart";

// Link scoring for finding the brand's allergen/GF guide.
const GUIDE_LINK_SCORES: Array<{ pattern: RegExp; score: number }> = [
  { pattern: /gluten/i, score: 5 },
  { pattern: /allerg/i, score: 4 },
  { pattern: /dietary|special[- ]?diet|food[- ]?sensitiv/i, score: 3 },
  { pattern: /nutrition/i, score: 2 },
  { pattern: /ingredient/i, score: 1 },
];

// Tried when the homepage links to nothing guide-like.
const COMMON_GUIDE_PATHS = [
  "/allergens",
  "/allergen",
  "/allergen-info",
  "/allergen-information",
  "/nutrition",
  "/nutrition-allergens",
  "/gluten-free",
];

interface BrandOutcome {
  result: ClassifierResult;
  sourceUrl: string;
  notes: string[];
  sourcesTried: number;
}

function scoreGuideLinks(links: PageLink[], brandUrl: string): string[] {
  const scored = new Map<string, number>();
  for (const link of links) {
    // Guides are usually on the brand's own site; PDFs may sit on a CDN.
    if (!sameSite(link.href, brandUrl) && !looksLikePdfUrl(link.href)) continue;
    const label = `${link.href} ${link.text}`;
    let score = 0;
    for (const { pattern, score: s } of GUIDE_LINK_SCORES) {
      if (pattern.test(label)) score = Math.max(score, s);
    }
    if (score > 0) scored.set(link.href, Math.max(scored.get(link.href) ?? 0, score));
  }
  return [...scored.entries()].sort((a, b) => b[1] - a[1]).map(([href]) => href);
}

async function probeGuidePaths(context: BrowserContext, brandUrl: string): Promise<string[]> {
  const found: string[] = [];
  for (const path of COMMON_GUIDE_PATHS) {
    try {
      const res = await context.request.get(new URL(path, brandUrl).href, { timeout: 10_000 });
      if (res.ok() && new URL(res.url()).pathname !== "/") found.push(res.url());
    } catch {
      // try the next path
    }
  }
  return found;
}

// Allergen matrices need the page layout (marks are often icons that text
// extraction drops), so in chart mode PDFs always go to Claude as documents.
async function readPdf(pdf: Buffer, label: string, brand: string, mode: ReadMode): Promise<ClassifierResult> {
  return mode === "chart" ? classifyAllergenChart({ kind: "pdf", data: pdf }, brand) : classifyPdf(pdf, label);
}

async function classifySource(
  context: BrowserContext,
  url: string,
  chain: ChainConfig,
  label: string,
  notes: string[],
  mode: ReadMode = "explicit",
): Promise<{ result: ClassifierResult; moreLinks: string[] } | null> {
  if (looksLikePdfUrl(url)) {
    const pdf = await downloadPdf(context, url);
    return pdf ? { result: await readPdf(pdf, label, chain.brand, mode), moreLinks: [] } : null;
  }

  const page = await context.newPage();
  try {
    let res;
    try {
      res = await gotoResilient(page, url);
    } catch (err) {
      if (!isDownloadError(err)) throw err;
      const pdf = await downloadPdf(context, url);
      return pdf ? { result: await readPdf(pdf, label, chain.brand, mode), moreLinks: [] } : null;
    }
    await assertNotBlocked(page, res?.status());
    await settlePage(page);
    await assertNotBlocked(page);

    const text = await combinedText(page);
    if (text.length > MAX_TEXT_CHARS && mode === "explicit") {
      notes.push(`guide text truncated (${text.length} chars): ${url}`);
    }
    // Hub pages link on to the real guide: PDFs first, then deeper guide pages.
    const links = scoreGuideLinks(await collectLinks(page), url).filter((l) => l !== url);
    const moreLinks = [...links.filter(looksLikePdfUrl), ...links.filter((l) => !looksLikePdfUrl(l))];
    if (text.length < 200) return { result: emptyResult(), moreLinks };

    const result =
      mode === "chart"
        ? await classifyAllergenChart({ kind: "text", text }, chain.brand)
        : await classifyWithClaude({ kind: "text", text }, label);
    return { result, moreLinks };
  } finally {
    await page.close();
  }
}

function emptyResult(): ClassifierResult {
  return { hasGlutenFree: false, hasGlutenFreeOption: false, confidence: 0, source: "chain_guide", items: [] };
}

async function resolveBrand(context: BrowserContext, chain: ChainConfig): Promise<BrandOutcome | null> {
  const notes: string[] = [];
  const label = `${chain.brand} (chain-wide allergen / nutrition guide)`;

  const home = await context.newPage();
  let candidates: string[];
  try {
    const res = await gotoResilient(home, chain.homepage);
    await assertNotBlocked(home, res?.status());
    await settlePage(home);
    await assertNotBlocked(home);
    candidates = scoreGuideLinks(await collectLinks(home), home.url());
  } finally {
    await home.close();
  }

  if (candidates.length === 0) {
    candidates = await probeGuidePaths(context, chain.homepage);
    if (candidates.length > 0) notes.push(`guide found by path probe`);
  }
  if (candidates.length === 0) return null;

  let result: ClassifierResult | null = null;
  let sourceUrl = "";
  // PDFs first: chains publish their allergen guide as a PDF far more often
  // than as readable HTML (nutrition "calculators" are JS apps).
  const queue = [...candidates.filter(looksLikePdfUrl), ...candidates.filter((c) => !looksLikePdfUrl(c))];
  const tried = new Set<string>();

  while (queue.length > 0 && tried.size < MAX_SOURCES_PER_BRAND) {
    const url = queue.shift()!;
    if (tried.has(url)) continue;
    tried.add(url);

    try {
      const outcome = await classifySource(context, url, chain, label, notes);
      if (!outcome) continue;
      // Guide pages often link to the actual allergen PDF — try those next.
      queue.unshift(...outcome.moreLinks.filter((p) => !tried.has(p)));
      result = mergeResults(result, outcome.result);
      if (!sourceUrl || foundGf(outcome.result)) sourceUrl = url;
      if (foundGf(result)) break;
    } catch (err) {
      notes.push(`source failed (${url}): ${errorMessage(err).split("\n")[0]}`);
    }
  }

  if (!result || !sourceUrl) return null;
  if (foundGf(result)) {
    return { result: { ...result, source: "chain_guide" }, sourceUrl, notes, sourcesTried: tried.size };
  }

  // No item is labelled gluten-free. Re-read the sources as allergen charts:
  // items with no wheat/gluten mark count as GF (gfSource "allergen_chart").
  const read = [...tried];
  const chartQueue = [...read.filter(looksLikePdfUrl), ...read.filter((u) => !looksLikePdfUrl(u))];
  for (const url of chartQueue.slice(0, MAX_CHART_SOURCES_PER_BRAND)) {
    try {
      const outcome = await classifySource(context, url, chain, label, notes, "chart");
      if (outcome && foundGf(outcome.result)) {
        notes.push("allergen chart: no wheat/gluten marked");
        return { result: outcome.result, sourceUrl: url, notes, sourcesTried: tried.size + 1 };
      }
    } catch (err) {
      notes.push(`chart read failed (${url}): ${errorMessage(err).split("\n")[0]}`);
    }
  }
  return { result, sourceUrl, notes, sourcesTried: tried.size };
}

async function applyToLocations(
  chain: ChainConfig,
  locationIds: string[],
  outcome: BrandOutcome,
  durationMs: number,
): Promise<void> {
  const { result, sourceUrl, notes } = outcome;
  const fromChart = result.source === "allergen_chart";
  const summary =
    `${chain.brand} ${fromChart ? "allergen chart" : "chain-wide allergen guide"}: ` +
    (result.allergenSummary ?? "no gluten-free information found.");

  await prisma.$transaction(async (tx) => {
    for (const restaurantId of locationIds) {
      await tx.restaurant.update({
        where: { id: restaurantId },
        data: {
          hasGlutenFree: result.hasGlutenFree,
          hasGlutenFreeOption: result.hasGlutenFreeOption,
          gfConfidence: result.confidence,
          gfSource: fromChart ? "allergen_chart" : "chain_guide",
          allergenSummary: summary.slice(0, 2000),
          scrapeStatus: "scraped",
          lastScrapedAt: new Date(),
        },
      });
      await tx.menuItem.deleteMany({ where: { restaurantId } });
      if (result.items.length > 0) {
        await tx.menuItem.createMany({
          data: result.items.map((item) => ({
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
          scrapeType: "chain_guide",
          urlScraped: sourceUrl,
          status: "success",
          itemsFound: result.items.length,
          gfItemsFound: result.items.filter((i) => i.isGlutenFree).length,
          errorMessage: notes.length > 0 ? notes.join(" | ").slice(0, 2000) : null,
          durationMs,
        },
      });
    }
  });
}

export async function runChainStage(opts: ChainStageOptions = {}): Promise<void> {
  if (!hasAnthropicKey()) {
    console.log("Chains stage skipped: ANTHROPIC_API_KEY is not set (allergen guides are read by Claude).");
    return;
  }

  const restaurants = await prisma.restaurant.findMany({
    where: { websiteUrl: { not: null } },
    select: { id: true, websiteUrl: true, gfSource: true, hasGlutenFree: true, hasGlutenFreeOption: true },
  });

  const locationsByBrand = new Map<string, string[]>();
  const resolvedBrands = new Set<string>(CHAINS.map((c) => c.brand));
  for (const r of restaurants) {
    const chain = findChain(r.websiteUrl);
    if (!chain) continue;
    locationsByBrand.set(chain.brand, [...(locationsByBrand.get(chain.brand) ?? []), r.id]);
    const resolved =
      (r.gfSource === "chain_guide" || r.gfSource === "allergen_chart") && (r.hasGlutenFree || r.hasGlutenFreeOption);
    if (!resolved) resolvedBrands.delete(chain.brand);
  }

  const brands = CHAINS.filter(
    (c) => locationsByBrand.has(c.brand) && !(opts.onlyUnresolved && resolvedBrands.has(c.brand)),
  );
  const totalLocations = [...locationsByBrand.values()].reduce((n, ids) => n + ids.length, 0);
  console.log(`Chains stage: ${brands.length} brands covering ${totalLocations} locations...`);

  const browser = await chromium.launch({ headless: true });
  const limit = pLimit(BRAND_CONCURRENCY);
  const unresolved: string[] = [];
  let gfBrands = 0;

  try {
    await Promise.all(
      brands.map((chain) =>
        limit(async () => {
          const started = Date.now();
          const ids = locationsByBrand.get(chain.brand)!;
          const context = await browser.newContext({
            userAgent:
              "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
              "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            viewport: { width: 1280, height: 1400 },
          });
          try {
            const outcome = await resolveBrand(context, chain);
            if (!outcome) {
              unresolved.push(`${chain.brand} (no guide found)`);
              console.log(`  ✗ ${chain.brand} — no allergen guide found (${ids.length} locations unchanged)`);
              return;
            }
            // No quotable GF wording (hub pages, JS nutrition calculators, allergen
            // matrices) is not evidence of "no GF" — leave the locations untouched.
            if (!foundGf(outcome.result)) {
              unresolved.push(`${chain.brand} (no GF wording, no readable allergen chart)`);
              console.log(
                `  ✗ ${chain.brand} — no GF wording or readable allergen chart after ${outcome.sourcesTried} source(s) (${ids.length} locations unchanged)` +
                  (outcome.notes.length ? `\n      ${outcome.notes.join("\n      ")}` : ""),
              );
              return;
            }
            await applyToLocations(chain, ids, outcome, Date.now() - started);
            const { result } = outcome;
            const gf =
              result.source === "allergen_chart"
                ? "GF (allergen chart)"
                : result.hasGlutenFree ? "GF" : result.hasGlutenFreeOption ? "GFO" : "none";
            if (gf !== "none") gfBrands++;
            console.log(
              `  ✓ ${chain.brand} — ${gf}, ${result.items.length} items → ${ids.length} locations (${outcome.sourceUrl})`,
            );
          } catch (err) {
            const message = errorMessage(err).split("\n")[0] ?? "";
            unresolved.push(`${chain.brand} (${message})`);
            console.log(`  ✗ ${chain.brand} — ${message} (${ids.length} locations unchanged)`);
          } finally {
            await context.close();
          }
        }),
      ),
    );
  } finally {
    await browser.close();
  }

  console.log(`\n✓ Chains stage complete: ${gfBrands} brands with GF/GFO, ${unresolved.length} unresolved`);
}
