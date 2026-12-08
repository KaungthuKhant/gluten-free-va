import { readFile } from "fs/promises";
import pLimit from "p-limit";
import { prisma } from "@gluten-free/db";
import { findChain } from "./chains.js";
import { hasAnthropicKey, judgeReviewMentions, type ReviewVerdict } from "./claudeClassifier.js";
import { errorMessage } from "./pageUtils.js";

// Phase 4: for restaurants whose menu can't be scraped (no website, blocked,
// unreachable, social-only), look for gluten-free mentions in customer reviews.
//
// Review text is used transiently and never stored — Google Maps Platform and
// Yelp terms restrict caching review content. Only a verdict and a one-line
// summary in Claude's own words are saved.

const CONCURRENCY = 4;
const REVIEW_CONFIDENCE = 0.5;

const GOOGLE_PLACE_URL = "https://places.googleapis.com/v1/places";
const YELP_BUSINESS_URL = "https://api.yelp.com/v3/businesses";

const GF_MENTION = /gluten|\bgf\b|celiac|coeliac/i;
const NEGATIVE_MENTION =
  /\bno (?:gluten[- ]free|gf)\b|\bnot? (?:gluten[- ]free|gf) (?:options?|friendly|menu)|nothing (?:gluten[- ]free|gf)|\bnot celiac/i;

const SOCIAL_HOSTS = /(^|\.)(facebook|instagram|linktr|tiktok|twitter|x)\.(com|ee)$/i;

export interface ReviewStageOptions {
  idsFile?: string;
  limit?: number;
  // Check every restaurant without GF data, not only unscrapeable ones.
  allNoGf?: boolean;
}

interface Target {
  id: string;
  name: string;
  googlePlaceId: string;
  yelpBusinessId: string | null;
  websiteUrl: string | null;
  scrapeStatus: string;
}

function isSocial(url: string | null): boolean {
  if (!url) return false;
  try {
    return SOCIAL_HOSTS.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

async function selectTargets(opts: ReviewStageOptions): Promise<Target[]> {
  const select = {
    id: true,
    name: true,
    googlePlaceId: true,
    yelpBusinessId: true,
    websiteUrl: true,
    scrapeStatus: true,
  } as const;

  if (opts.idsFile) {
    const ids = (await readFile(opts.idsFile, "utf8")).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    return prisma.restaurant.findMany({ where: { id: { in: ids } }, select, ...(opts.limit && { take: opts.limit }) });
  }

  const noGf = await prisma.restaurant.findMany({
    where: { hasGlutenFree: false, hasGlutenFreeOption: false },
    select,
  });

  const targets = noGf
    // Chains are resolved from their brand allergen guide instead.
    .filter((r) => !findChain(r.websiteUrl))
    .filter(
      (r) =>
        opts.allNoGf ||
        !r.websiteUrl ||
        r.scrapeStatus === "failed" ||
        r.scrapeStatus === "pending" ||
        isSocial(r.websiteUrl),
    );

  return opts.limit ? targets.slice(0, opts.limit) : targets;
}

// Sentences around each gluten mention — enough context to judge, nothing more.
function mentionExcerpts(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => GF_MENTION.test(sentence))
    .map((s) => s.trim().slice(0, 300));
}

async function fetchGoogleReviews(placeId: string, apiKey: string): Promise<string[]> {
  const res = await fetch(`${GOOGLE_PLACE_URL}/${encodeURIComponent(placeId)}`, {
    headers: { "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": "reviews" },
  });
  if (!res.ok) {
    throw new Error(`Google Places API error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  const json = (await res.json()) as {
    reviews?: Array<{ text?: { text?: string }; originalText?: { text?: string } }>;
  };
  return (json.reviews ?? [])
    .map((r) => r.originalText?.text ?? r.text?.text ?? "")
    .filter(Boolean);
}

class YelpUnavailableError extends Error {}

async function fetchYelpReviews(businessId: string, apiKey: string): Promise<string[]> {
  const res = await fetch(`${YELP_BUSINESS_URL}/${encodeURIComponent(businessId)}/reviews?limit=3`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  // The reviews endpoint isn't included in every Yelp plan — stop using it then.
  if (res.status === 401 || res.status === 403) {
    throw new YelpUnavailableError(`Yelp reviews unavailable (HTTP ${res.status})`);
  }
  if (!res.ok) return [];
  const json = (await res.json()) as { reviews?: Array<{ text?: string }> };
  return (json.reviews ?? []).map((r) => r.text ?? "").filter(Boolean);
}

function heuristicVerdict(excerpts: string[]): { verdict: ReviewVerdict; summary: string } {
  if (excerpts.some((e) => NEGATIVE_MENTION.test(e))) {
    return { verdict: "none", summary: "Reviewers mention a lack of gluten-free options." };
  }
  // Without Claude we can't tell a GF menu from a GF bun — claim the weaker one.
  return { verdict: "gfo", summary: "Customer reviews mention gluten-free options." };
}

export async function runReviewStage(opts: ReviewStageOptions = {}): Promise<void> {
  const googleKey = process.env["GOOGLE_PLACES_API_KEY"];
  if (!googleKey) {
    console.log("Reviews stage skipped: GOOGLE_PLACES_API_KEY is not set.");
    return;
  }
  let yelpKey = process.env["YELP_API_KEY"] || null;
  const useClaude = hasAnthropicKey();

  const targets = await selectTargets(opts);
  if (targets.length === 0) {
    console.log("Reviews stage: no restaurants to check.");
    return;
  }
  console.log(`Reviews stage: checking customer reviews for ${targets.length} restaurants...`);
  if (!useClaude) console.log("  ⚠ ANTHROPIC_API_KEY not set — using a keyword heuristic for review mentions.");

  const counts: Record<ReviewVerdict | "no_mention" | "error", number> = {
    gf: 0, gfo: 0, none: 0, unclear: 0, no_mention: 0, error: 0,
  };
  const limit = pLimit(CONCURRENCY);

  await Promise.all(
    targets.map((r) =>
      limit(async () => {
        const started = Date.now();
        try {
          const reviews = await fetchGoogleReviews(r.googlePlaceId, googleKey);
          let sources = `${reviews.length} Google`;

          if (yelpKey && r.yelpBusinessId) {
            try {
              const yelp = await fetchYelpReviews(r.yelpBusinessId, yelpKey);
              reviews.push(...yelp);
              sources += `, ${yelp.length} Yelp`;
            } catch (err) {
              if (err instanceof YelpUnavailableError) {
                console.log(`  ⚠ ${err.message} — continuing with Google reviews only.`);
                yelpKey = null;
              }
            }
          }

          const excerpts = reviews.flatMap(mentionExcerpts);
          let outcome: { verdict: ReviewVerdict; summary: string } | null = null;
          if (excerpts.length > 0) {
            outcome = useClaude ? await judgeReviewMentions(excerpts, r.name) : heuristicVerdict(excerpts);
          }

          const positive = outcome?.verdict === "gf" || outcome?.verdict === "gfo";
          await prisma.$transaction(async (tx) => {
            if (positive && outcome) {
              // Reviews add a GF signal; they never remove one (checked: no GF yet).
              await tx.restaurant.update({
                where: { id: r.id },
                data: {
                  hasGlutenFree: outcome.verdict === "gf",
                  hasGlutenFreeOption: outcome.verdict === "gfo",
                  gfConfidence: REVIEW_CONFIDENCE,
                  gfSource: "reviews",
                  allergenSummary: `From customer reviews: ${outcome.summary}`.slice(0, 2000),
                },
              });
            }
            await tx.scrapeLog.create({
              data: {
                restaurantId: r.id,
                scrapeType: "reviews",
                urlScraped: null,
                status: "success",
                // Verdict only — never review text.
                errorMessage: `reviews: ${sources}; mentions: ${excerpts.length}; verdict: ${outcome?.verdict ?? "no_mention"}`,
                durationMs: Date.now() - started,
              },
            });
          });

          counts[outcome?.verdict ?? "no_mention"]++;
          const label = outcome ? outcome.verdict.toUpperCase() : "no mention";
          console.log(`  ✓ ${r.name} — ${label} (${sources} reviews, ${excerpts.length} mentions)`);
        } catch (err) {
          counts.error++;
          console.log(`  ✗ ${r.name} — ${errorMessage(err).split("\n")[0]}`);
        }
      }),
    ),
  );

  console.log(
    `\n✓ Reviews stage complete: GF ${counts.gf}, GFO ${counts.gfo}, ` +
      `negative ${counts.none}, unclear ${counts.unclear}, no mention ${counts.no_mention}, errors ${counts.error}`,
  );
}
