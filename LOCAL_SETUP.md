# Local Setup Guide

This guide walks you through running the GlutenFree VA project on your own computer from scratch. Follow every step in order — each one builds on the last.

> **All terminal commands in this guide are run from the `GlutenFreeWebsite` folder** unless a step says otherwise.

---

## What You Will Need

Before starting, you need four things installed on your computer:

| Tool | What it is | Required? |
|---|---|---|
| **Node.js** (via nvm) | Runs JavaScript/TypeScript on your computer | Yes |
| **Docker Desktop** | Runs the PostgreSQL database locally | Yes |
| **pnpm** | Installs the project's code dependencies | Yes |
| **VS Code** (or any editor) | For reading and editing the code | Recommended |

The sections below walk through installing each one.

---

## Step 1 — Install nvm and Node.js

**nvm** (Node Version Manager) lets you install and switch between versions of Node.js. This project requires Node.js version 20.

### On Mac or Linux

1. Open your **Terminal** app.
2. Run this command to install nvm:
   ```bash
   curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
   ```
3. Close your terminal and open a new one (this loads nvm into your shell).
4. Verify nvm installed correctly:
   ```bash
   nvm --version
   ```
   You should see a version number like `0.39.7`. If you see "command not found", close and reopen the terminal again.
5. Install Node.js 20:
   ```bash
   nvm install 20
   nvm use 20
   ```
6. Verify Node is installed:
   ```bash
   node --version
   ```
   You should see `v20.x.x`.

### On Windows

Use **nvm-windows** instead:
1. Download the installer from: https://github.com/coreybutler/nvm-windows/releases
2. Download the file named `nvm-setup.exe` under the latest release.
3. Run the installer and follow the prompts.
4. Open a new **Command Prompt** (as Administrator) and run:
   ```bash
   nvm install 20
   nvm use 20
   node --version
   ```

---

## Step 2 — Install Docker Desktop

Docker Desktop runs the PostgreSQL database locally on your computer in an isolated container. You don't need to install PostgreSQL separately.

1. Go to https://www.docker.com/products/docker-desktop/
2. Click the download button for your operating system (Mac, Windows, or Linux).
3. Open the downloaded file and follow the installation instructions.
4. After installing, **open Docker Desktop** and wait for it to finish starting up. You'll see a green icon in your menu bar (Mac) or taskbar (Windows) when it's ready.
5. Verify Docker is running by opening a terminal and running:
   ```bash
   docker --version
   ```
   You should see something like `Docker version 25.x.x`.

> **Important:** Docker Desktop must be running (the app must be open) every time you work on this project.

---

## Step 3 — Install pnpm

pnpm is the package manager this project uses to install its dependencies. Think of it like npm but faster and designed for projects with multiple sub-packages.

1. With Node.js already installed (Step 1), run:
   ```bash
   npm install -g pnpm@8
   ```
2. Verify it installed:
   ```bash
   pnpm --version
   ```
   You should see `8.x.x`.

---

## Step 4 — Get a Google Places API Key

The scraper uses Google's Places API to find all restaurants within 20 miles of Mechanicsville, VA. You need a free API key from Google.

**Google gives you $200 in free credits per month.** The scraper uses roughly $5–15 of that for a full discovery run, so it is effectively free.

### How to get the key:

1. Go to https://console.cloud.google.com/ and sign in with a Google account.

2. At the top of the page, click the project selector dropdown (it may say "My First Project" or "Select a project"). Then click **New Project**.
   - Give it a name like `glutenfree-va`
   - Click **Create**
   - Wait a few seconds, then click the notification that says your project was created to switch to it

3. In the left sidebar, click **APIs & Services** → **Library**.

4. In the search bar, type **Places API (New)** and press Enter.
   - Click on **Places API (New)** in the results
   - Click the blue **Enable** button
   - Wait for it to enable

5. Now go to **APIs & Services** → **Credentials** in the left sidebar.

6. Click **+ Create Credentials** at the top → select **API key**.
   - A dialog will pop up showing your new API key — it looks like: `AIzaSyBxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`
   - Click **Copy** to copy it, then click **Close**

7. **Optional but recommended — restrict the key to avoid misuse:**
   - Click the pencil icon (Edit) next to your new key
   - Under **API restrictions**, select **Restrict key**
   - In the dropdown, check **Places API (New)**
   - Click **Save**

8. Keep this key somewhere safe — you will paste it into the `.env` file in Step 7.

> **Note:** Google requires a billing account to use the API, but you won't be charged unless you exceed $200/month in usage, which is very unlikely for a personal project. Go to **Billing** in the left sidebar to add a card if prompted.

---

## Step 5 — Get a Yelp Fusion API Key (Optional)

> **You can skip this step entirely.** The Yelp API is optional. Without it, the scraper uses Google's own cuisine category data instead, which gives correct results for roughly 85–90% of restaurants. Only add Yelp if you want slightly more precise cuisine categorization.

The scraper can use Yelp's Fusion API to get richer cuisine category data for each restaurant. The free tier allows 500 requests per day.

### How to get the key (if you want it):

1. Go to https://www.yelp.com/developers and click **Get Started** or **Log in**.
   - You can use an existing Yelp account or create a new one

2. Once logged in, go to https://www.yelp.com/developers/v3/manage_app

3. Click **Create New App**.

4. Fill in the form:
   - **App Name:** `GlutenFree VA` (or any name you want)
   - **Industry:** `Web`
   - **Contact Email:** your email address
   - **Description:** `Finding gluten-free restaurants near Mechanicsville VA`
   - Check the checkbox to agree to the Terms of Service
   - Click **Create**

5. After creating the app, you will be taken to a page that shows your **API Key** — it looks like a long string of letters and numbers.
   - Click the copy icon next to it

6. Save this key for Step 7. If you are skipping Yelp, just leave `YELP_API_KEY` empty in your `.env` file.

---

## Step 5b — Get an Anthropic API Key (Optional)

> **You can skip this step, but you'll miss some restaurants.** Without this key, all HTML menus still work, but PDF menus and image-only menus are skipped (the scraper prints a warning and notes it in the scrape log).

The scraper uses Claude Haiku (a fast, cheap AI model) for two things: reading PDF menus (including scanned PDFs), and reading **screenshots** of pages that have almost no text — sites whose menu is an image, or that never finished rendering. Cost: about a cent per restaurant that needs it; a full run is a few dollars at most.

### How to get the key (if you want it):

1. Go to https://console.anthropic.com and sign in (or create a free account).

2. In the left sidebar, click **API Keys**.

3. Click **Create Key**, give it a name like `glutenfree-scraper`, and click **Create Key**.

4. Copy the key — it looks like `sk-ant-...`. **You can only see it once**, so copy it immediately.

5. Save this key for Step 7.

---

## Step 6 — Install Project Dependencies

Now that you have the tools installed, open a terminal, navigate to the `GlutenFreeWebsite` folder, and install all code dependencies.

```bash
# Make sure you're using Node 20
nvm use 20

# Install all dependencies across the entire project
pnpm install
```

This will download all the libraries the project needs. It may take 1–2 minutes the first time. When it finishes, you'll see `Done in Xs`.

---

## Step 7 — Set Up Your Environment File

The project reads API keys and database credentials from a file called `.env`. This file is never committed to Git (it's in `.gitignore`) so you need to create your own copy.

1. In your terminal, from the `GlutenFreeWebsite` folder, run:
   ```bash
   cp .env.example .env
   ```
   This creates a new file called `.env` by copying the example file.

2. Open `.env` in your code editor. Find these lines and fill in your values:

   - **Required** — paste your Google key between the quotes:
     ```
     GOOGLE_PLACES_API_KEY="AIzaSyBxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
     ```
   - **Optional** — paste your Yelp key if you have one, or leave it empty:
     ```
     YELP_API_KEY=""
     ```
     Leaving `YELP_API_KEY` empty is fine — the scraper will use Google's cuisine data instead.
   - **Optional** — paste your Anthropic key if you have one, or leave it empty:
     ```
     ANTHROPIC_API_KEY=""
     ```
     Leaving `ANTHROPIC_API_KEY` empty is fine — PDF menus will be skipped (logged as failed) and all HTML menus still work.
   - Leave `DATABASE_URL`, `DIRECT_URL`, and `NEXT_PUBLIC_APP_URL` exactly as they are.

3. Save the file.

> **Never share your `.env` file or commit it to GitHub.** It contains private API keys.

---

## Step 8 — Start the Database

1. Make sure Docker Desktop is open and running (green icon in your menu bar or taskbar).

2. In your terminal, from the `GlutenFreeWebsite` folder, run:
   ```bash
   docker compose up -d
   ```
   The `-d` flag runs it in the background so your terminal stays free.

3. Verify PostgreSQL is running:
   ```bash
   docker ps
   ```
   You should see a row with `postgres:16-alpine` in the `IMAGE` column and `Up` in the `STATUS` column.

> If you restart your computer, Docker Desktop may stop. Just reopen Docker Desktop and run `docker compose up -d` again before working on the project.

---

## Step 9 — Set Up the Database Tables

Now create the database tables and fill in the list of food cuisine categories.

```bash
# Create all the database tables (applies all existing migration files)
pnpm --filter @gluten-free/db exec prisma migrate dev

# Seed the cuisine categories (American, Italian, Mexican, etc.)
pnpm db:seed
```

The migrate command applies all existing migration files silently — no prompt needed. You should see a line like:
```
Your database is now in sync with your schema.
```

Then the seed should output:
```
Seeding food categories...
✓ Seeded 22 food categories
```

> **Adding new migrations later:** If you change `schema.prisma` after initial setup, run `pnpm --filter @gluten-free/db exec prisma migrate dev --name <description>` to create and apply a named migration.

---

## Step 10 — Run the Scraper

This is the step that collects all the restaurant data. The scraper does three things automatically:
1. Calls Google Places (and optionally Yelp) across a **70-point grid** covering Mechanicsville, Richmond city, Short Pump / West End and the wider metro — expected result: **500–800 unique restaurants**
2. Visits each restaurant's website with a headless browser, scrolls it so lazy-loaded content appears, and finds the menu page (falling back to common paths like `/menu` when there's no menu link)
3. Scans each menu for gluten-free items and GF-option items using a five-tier classifier:
   - **HTML menus:** regex scan → section heading detection → inline tags like `(GF)` → CSS class markers like `class="gluten-free"` → and if the site has a dedicated GF sub-page (e.g. `/menus/richmond/gluten-free/`), navigates there and extracts all items as GF (no API key needed). Menus embedded in iframes (Toast, BentoBox, etc.) are included.
   - **PDF menus:** text PDFs are extracted with `pdf-parse` and sent to Claude Haiku; scanned PDFs are sent to Claude directly (requires `ANTHROPIC_API_KEY`)
   - **Image menus / near-empty pages:** screenshots go to Claude Haiku (requires `ANTHROPIC_API_KEY`)
   - Claude must quote the menu's own gluten-free wording for every item it reports; anything it can't back with a quote is discarded. Cookie banners and menu legends ("GF = gluten free") are ignored.

```bash
pnpm scraper:run
```

> **This will take 20–45 minutes** depending on your internet speed. The scraper visits hundreds of restaurant websites one by one.

While it runs, you'll see output like:
```
🌾 Gluten Free Restaurant Scraper
   Stage: all

Stage 1: Fetching restaurants from Google Places API...
  Searching 18 grid points (10-mile radius each)...
  Grid point 1/18: 37.6135, -77.3641
    → 20 returned, 20 new (20 total unique)
  ...
✓ Stage 1 complete: 280 restaurants upserted

Stage 2: Scraping menus for 250 restaurants...
  ✓ [success] Some Restaurant — https://somerestaurant.com (menu_page, GF, 6 items)
  ✗ [blocked] Another Place — https://anotherplace.com (blocked: HTTP 403 at ...)
  ...
✓ Stage 2 complete
```

Some restaurants will fail (their website may be down or block scrapers) — that's normal. The scraper marks them as `failed` and moves on. Sites behind bot protection (Cloudflare, Imperva) are reported as `blocked`.

### Chains and reviews stages

`pnpm scraper:run` also runs two final stages; you can run them on their own:

```bash
pnpm scraper:chains    # reads each national chain's allergen guide once and applies it to all its locations
pnpm scraper:reviews   # checks Google (and Yelp) reviews for GF mentions on restaurants whose menu can't be scraped
```

- **Menu item names:** when a menu page mentions gluten-free but the scraper can't tell which dishes, Claude reads the page text to list them (needs `ANTHROPIC_API_KEY`).
- **Chains** needs `ANTHROPIC_API_KEY`. If a chain's guide labels nothing gluten-free, its allergen chart is read instead. Items with no wheat/gluten mark count as gluten-free and are shown with an "allergen chart" source. Charts are read by Claude Sonnet, which costs a few cents per chart, because Haiku misread the table columns. A chart where an obviously wheat-based item (bun, breaded, sandwich…) comes back unmarked is rejected as misread. Chains with neither, or whose site blocks scrapers, are reported as unresolved and left unchanged. To redo only the unresolved brands, run `pnpm --filter @gluten-free/scraper exec tsx src/index.ts --stage chains --only-unresolved`.
- **Reviews** needs `GOOGLE_PLACES_API_KEY`; `ANTHROPIC_API_KEY` makes the judgement much better. It reads at most 5 Google reviews per restaurant, so it finds only a few. Review text is never saved. Results show on the site as a blue "GF in reviews" badge, separate from menu-confirmed GF. Add `--all-no-gf` (via `pnpm --filter @gluten-free/scraper exec tsx src/index.ts --stage reviews --all-no-gf`) to check every restaurant without GF data. That costs more Google credit.

### Re-scraping specific restaurants

Normal runs only scrape restaurants still `pending`. To go back over others, run the scrape stage with one of these flags:

```bash
# Also retry everything whose last scrape failed
pnpm --filter @gluten-free/scraper exec tsx src/index.ts --stage scrape --retry-failed

# Scrape exactly the restaurant IDs listed in a file (one per line), whatever their status
pnpm --filter @gluten-free/scraper exec tsx src/index.ts --stage scrape --ids-file ids.txt   # path is relative to where you run the command

# Add --limit <n> to try a handful first
```

Restaurants whose website is a Facebook/Instagram/Linktree page, and chain locations (handled by the chains stage), are always skipped by the scrape stage.

**You only need to run this once.** After that, restaurant data is stored in your local database permanently until you reset it.

---

## Step 11 — Start the Website

```bash
pnpm dev
```

You should see:
```
▲ Next.js 16.x.x
- Local:        http://localhost:3000
```

Open your browser and go to **http://localhost:3000**. You should see the GlutenFree VA homepage with:
- A green hero section at the top
- A grid of cuisine categories
- A section showing GF-friendly restaurants near Mechanicsville

---

## Verifying Everything Works

Once the site loads, try these to confirm everything is connected:

| Test | What to do | What you should see |
|---|---|---|
| Home page loads | Open http://localhost:3000 | Hero section + categories grid + featured GF restaurants |
| GF item pills | Look at any restaurant card that has GF items | Small green/amber pill tags showing item names below the GF badge |
| Browse by cuisine | Click any cuisine card | List of restaurants in that category |
| GF filter | Click "Gluten Free" on the restaurants page | Only restaurants with GF items shown |
| GF Options filter | Click "GF Options" | Restaurants with GF or modifiable items |
| Restaurant detail | Click any restaurant card | Full detail page with menu items highlighted in green (GF) or amber (GFO) |
| Search | Go to the search page, type a name | Matching restaurants appear |

---

## Stopping the Project

When you're done working:

```bash
# Stop the Next.js dev server
# Press Ctrl + C in the terminal where `pnpm dev` is running

# Stop the database (optional — saves a bit of memory)
docker compose down
```

---

## Starting Again Later

Next time you want to work on the project:

```bash
# 1. Switch to the right Node version
nvm use 20

# 2. Start the database (must be running before the website)
docker compose up -d

# 3. Start the website
pnpm dev
```

You do NOT need to run `pnpm install`, `pnpm db:migrate`, `pnpm db:seed`, or `pnpm scraper:run` again — those are one-time setup steps.

---

## Troubleshooting

### "command not found: pnpm"
Run `npm install -g pnpm@8` to reinstall pnpm, then try again.

### "command not found: nvm"
Close your terminal completely and open a new one. If still not found, re-run the nvm install command from Step 1.

### "Cannot connect to database" or Prisma errors
Docker Desktop may not be running. Open Docker Desktop, wait for it to start, then run `docker compose up -d`.

### "GOOGLE_PLACES_API_KEY is not set"
You either forgot to fill in your `.env` file (Step 7) or the file isn't saved. Open `.env` and confirm your key is between the quotes.

### The scraper finds 0 restaurants
Your Google Places API key may not have the **Places API (New)** enabled. Go back to Step 4 and confirm you enabled "Places API (New)" (not just "Places API" — there are two different ones).

### "ANTHROPIC_API_KEY not set — PDF menus and screenshot fallback are disabled"
This is a warning, not a crash. PDF and image menus are skipped when `ANTHROPIC_API_KEY` is empty. If you want them classified, go back to Step 5b and add your key to `.env`.

### `SyntaxError: ... does not provide an export named 'prisma'`
You're on Node 18. Run `nvm use` in the project root (Node 20 is required) and try again.

### The website loads but shows "No restaurant data yet"
The scraper hasn't been run yet, or it failed silently. Run `pnpm scraper:run` and watch for error messages.

### Port 3000 is already in use
Another app is using that port. Either stop the other app or start Next.js on a different port:
```bash
pnpm --filter @gluten-free/web dev -- -p 3001
```
Then open http://localhost:3001 instead.

### Port 5432 is already in use
You may already have PostgreSQL installed locally (Postgres.app, Homebrew, or a login agent).
Rather than stopping it, run the container on a different host port so both can run side by side:

1. Set `POSTGRES_HOST_PORT=5433` in `.env` (the root file). `docker-compose.yml` reads this
   variable and falls back to `5432` when it is unset, so no edit to the compose file is needed.
2. Change the port to `5433` in **both** `DATABASE_URL` and `DIRECT_URL` — and do it in
   **both** `.env` files (see the note below).
3. Recreate the container: `docker compose up -d`

Confirm which process holds the port with:
```bash
lsof -nP -iTCP:5432 -sTCP:LISTEN
```

> **Two `.env` files — important:** there is a root `.env` *and* a `packages/db/.env`. The Next.js
> app and the scraper read the root one; the **Prisma CLI reads `packages/db/.env`**. If the two
> disagree, `pnpm db:migrate` and `prisma studio` will silently talk to a different database than
> the website does. Always change `DATABASE_URL` / `DIRECT_URL` in both.
