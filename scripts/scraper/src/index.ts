import { config } from "dotenv";
import { resolve } from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";
import { prisma } from "@gluten-free/db";
import { runDiscovery } from "./discovery.js";
import { runMenuScraper, type MenuScraperOptions } from "./menuScraper.js";
import { runChainStage, type ChainStageOptions } from "./chainStage.js";
import { runReviewStage, type ReviewStageOptions } from "./reviewStage.js";

// Load .env from the monorepo root (two levels up from scripts/scraper/)
const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, "../../../.env") });

type Stage = "discover" | "scrape" | "chains" | "reviews" | "all";

const USAGE = `Usage: tsx src/index.ts [--stage discover|scrape|chains|reviews|all] [options]

Stages (all = discover → scrape → chains → reviews):
  discover   find restaurants via Google Places / Yelp
  scrape     scrape restaurant websites for GF menu items
  chains     resolve national chains once per brand from their allergen guide
  reviews    check customer reviews for GF mentions (no-website / blocked / social-only)

Options:
  --retry-failed     scrape: also re-scrape restaurants whose last scrape failed
  --ids-file <path>  scrape/reviews: process exactly the restaurant IDs in the file (one per line)
  --limit <n>        scrape/reviews: process at most n restaurants (trial run)
  --all-no-gf        reviews: check every restaurant without GF data, not just unscrapeable ones
  --only-unresolved  chains: skip brands whose locations already have GF data from a guide/chart`;

function parseArgs(): {
  stage: Stage;
  scraper: MenuScraperOptions;
  chains: ChainStageOptions;
  reviews: ReviewStageOptions;
} {
  const args = process.argv.slice(2);
  const valueOf = (flag: string): string | undefined => {
    const i = args.indexOf(flag);
    return i !== -1 ? args[i + 1] : undefined;
  };
  const fail = (msg: string): never => {
    console.error(`${msg}\n\n${USAGE}`);
    process.exit(1);
  };

  const stage = (valueOf("--stage") ?? "all") as Stage;
  if (!["discover", "scrape", "chains", "reviews", "all"].includes(stage)) fail(`Invalid stage "${stage}".`);

  const scraper: MenuScraperOptions = {};
  if (args.includes("--retry-failed")) scraper.retryFailed = true;

  if (args.includes("--ids-file")) {
    const idsFile = valueOf("--ids-file");
    if (!idsFile || idsFile.startsWith("--")) fail("--ids-file needs a path.");
    scraper.idsFile = resolve(process.env["INIT_CWD"] ?? process.cwd(), idsFile!);
  }

  if (args.includes("--limit")) {
    const n = Number(valueOf("--limit"));
    if (!Number.isInteger(n) || n < 1) fail("--limit needs a positive integer.");
    scraper.limit = n;
  }

  const reviews: ReviewStageOptions = {
    ...(scraper.idsFile && { idsFile: scraper.idsFile }),
    ...(scraper.limit && { limit: scraper.limit }),
    ...(args.includes("--all-no-gf") && { allNoGf: true }),
  };

  const chains: ChainStageOptions = { ...(args.includes("--only-unresolved") && { onlyUnresolved: true }) };

  return { stage, scraper, chains, reviews };
}

async function main(): Promise<void> {
  const { stage, scraper, chains, reviews } = parseArgs();

  console.log(`\n🌾 Gluten Free Restaurant Scraper`);
  console.log(`   Stage: ${stage}`);
  console.log(`   Time:  ${new Date().toISOString()}\n`);

  try {
    if (stage === "discover" || stage === "all") {
      await runDiscovery();
    }

    if (stage === "scrape" || stage === "all") {
      await runMenuScraper(scraper);
    }

    // Chains and reviews run after scraping so its results can't overwrite theirs.
    if (stage === "chains" || stage === "all") {
      await runChainStage(chains);
    }

    if (stage === "reviews" || stage === "all") {
      await runReviewStage(reviews);
    }

    console.log("\n✅ Scraper finished successfully");
  } catch (err) {
    console.error("\n❌ Scraper failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
