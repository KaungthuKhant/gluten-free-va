# GlutenFree VA

Find restaurants with gluten-free food around Mechanicsville and Richmond, Virginia.

**Live site:** https://gluten-free-va.vercel.app

The site discovers about 850 local restaurants, reads their menus, and shows which ones mark dishes as **gluten-free (GF)** or **can be made gluten-free (GFO)**. You can search and filter them by cuisine, GF status, and name.

## Features

- **Search and filter.** Filter by cuisine, "Gluten Free only" or "GF Options", and name. All filter state lives in the URL, so links can be shared.
- **GF dishes per restaurant.** Each restaurant page lists its gluten-free and GF-option dishes, grouped by menu section.
- **Source on every result.** Each GF result says where it came from, because a menu label and a review mention are not equally reliable:
  - the restaurant's own menu
  - the chain's official allergen guide or allergen chart
  - customer reviews, which get a separate neutral badge
- **Cuisine browsing** with restaurant counts per category.

## How the data is collected

A TypeScript CLI scraper (`scripts/scraper`) runs in stages.

| Stage | What it does |
|---|---|
| **Discover** | Queries the Google Places API (and optionally Yelp) over a 70-point grid of the Richmond metro area, with search radii of 0.5, 1 and 5 miles. |
| **Scrape** | Opens each restaurant's website in headless Chromium (Playwright). It finds the menu page and any dedicated GF sub-page, reads content inside iframes, and handles lazy loading and bot walls. |
| **Classify** | A rule-based HTML classifier first looks for GF markers: `(GF)` tags, GF sections, CSS classes, and dedicated GF pages. Harder cases go to an LLM (Anthropic's Claude API): PDF menus, scanned and image-only menus, and pages that mention GF without naming dishes. Every LLM-reported dish must include a verbatim quote from the menu; anything without one is discarded. |
| **Chains** | National chains are resolved **once per brand** from their official allergen guide, then applied to every location. When a chain labels nothing gluten-free, its allergen chart is read instead, with safeguards against misread tables. |
| **Reviews** | For restaurants with no readable menu, Google reviews are checked for gluten-free mentions. Review text is never stored. |

Every scrape attempt is logged to a `ScrapeLog` table for auditing.

## Tech stack

- **Web:** Next.js 16 (App Router, React Server Components), Tailwind CSS, Radix UI
- **Data:** PostgreSQL, Prisma, Zod-validated API routes, ISR and HTTP caching
- **Scraper:** Playwright, Cheerio, pdf-parse, Anthropic SDK
- **Tooling:** pnpm workspaces, Turborepo, strict TypeScript across all packages

## Project layout

```
apps/web/          Next.js site and API routes
packages/db/       Prisma schema, migrations, seed data
packages/types/    Shared TypeScript types (web + scraper)
scripts/scraper/   Discovery, menu scraping and GF classification CLI
```

## Getting started

Requirements: Node 20+, pnpm 8, Docker.

```bash
nvm use
pnpm install
cp .env.example .env        # add your API keys
docker compose up -d        # PostgreSQL
pnpm db:migrate && pnpm db:seed
pnpm scraper:run            # populate restaurant data
pnpm dev                    # http://localhost:3000
```

- **[LOCAL_SETUP.md](LOCAL_SETUP.md):** step-by-step local setup, getting API keys, and troubleshooting
- **[DEPLOYMENT.md](DEPLOYMENT.md):** deploying to Vercel with a Supabase database. Production data is a copy of the local database: run `pnpm db:copy-to-prod` after scraping.

## API

| Endpoint | Description |
|---|---|
| `GET /api/restaurants` | Paginated list. Params: `category`, `gf`, `gfo`, `q`, `page`, `pageSize` |
| `GET /api/restaurants/[slug]` | One restaurant, with its GF dishes |
| `GET /api/categories` | Cuisine categories with counts |
| `GET /api/search` | Name search. Params: `q` (required), `gf`, `gfo`, `category` |

## Disclaimer

Gluten-free information is collected automatically and can be wrong or out of date. Always confirm with the restaurant before ordering, especially if you have celiac disease.
