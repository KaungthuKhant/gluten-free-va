# Deployment Guide — Hosting GlutenFree VA

This guide walks you through putting the website live on the internet so others can visit it. It uses two free platforms:

- **Vercel** — hosts the Next.js website (made by the same team that built Next.js)
- **Supabase** — hosts the PostgreSQL database in the cloud

Both have generous free tiers that comfortably handle a small audience.

> **All terminal commands are run from the `GlutenFreeWebsite` folder** unless a step says otherwise.

---

## How the Security Works (Read This First)

Before following any steps, it helps to understand what is sensitive and how it is protected. This project is designed so that **no sensitive credentials ever reach the browser**.

| Credential | Where it lives | Who can see it |
|---|---|---|
| `DATABASE_URL` | Vercel server environment only | Only your Next.js server code — never sent to the browser |
| `GOOGLE_PLACES_API_KEY` | Your local `.env` only | Only you, on your computer — never uploaded anywhere |
| `YELP_API_KEY` | Your local `.env` only | Only you, on your computer — never uploaded anywhere |
| `ANTHROPIC_API_KEY` | Your local `.env` only | Only you, on your computer — never uploaded anywhere |
| Supabase database | Behind Supabase's connection pooler | Only your Vercel server via an encrypted SSL connection |

**The Google, Yelp, and Anthropic API keys are only used when you run the scraper on your own computer.** The live website never needs them, so they are never uploaded to Vercel. Even if someone inspected every network request from the browser, there are no API keys to find.

The website is also protected by security headers (already configured in `apps/web/next.config.ts`) that tell browsers to:
- Refuse to embed the site in an iframe on another website
- Block resources from unknown external sources
- Never expose the site's internal referrer URLs to third parties
- Disable browser features the site doesn't use (camera, microphone, location)

---

## What You Will Need

- A **GitHub** account (free) — code is pushed here so Vercel can deploy it automatically
- A **Vercel** account (free) — hosts the website
- A **Supabase** account (free) — hosts the database
- The local setup already working (follow `LOCAL_SETUP.md` first)

---

## Step 1 — Push Your Code to GitHub

Vercel deploys directly from a GitHub repository. Every time you push new code, Vercel automatically rebuilds the site.

### Create a GitHub repository

1. Go to https://github.com and sign in.
2. Click the **+** icon in the top-right corner → **New repository**.
3. Fill in the form:
   - **Repository name:** `glutenfree-va` (or anything you prefer)
   - **Visibility:** Select **Private** — this keeps your code private. You can make it public later if you want to show it off in your portfolio.
   - Leave everything else as the default
   - Click **Create repository**
4. GitHub will show you a page with setup instructions. Copy the repository URL — it looks like: `https://github.com/your-username/glutenfree-va.git`

### Push your local code

In your terminal, from the `GlutenFreeWebsite` folder:

```bash
# Initialize Git (if not already done)
git init

# Add a .gitignore safety check — confirm .env is listed
cat .gitignore | grep ".env"
# You should see:  .env
# If you don't see it, STOP and add ".env" to .gitignore before continuing
```

```bash
# Stage all files for the first commit
git add .

# Create the first commit
git commit -m "Initial commit"

# Connect your local folder to the GitHub repository you just created
# Replace the URL below with your actual repository URL
git remote add origin https://github.com/your-username/glutenfree-va.git

# Push the code to GitHub
git branch -M main
git push -u origin main
```

5. Refresh your GitHub repository page — you should see all your project files listed there.

> **Safety check:** Look through the file list on GitHub. You should see `.env.example` but NOT `.env`. If you see a `.env` file, stop immediately — delete it from GitHub and add `.env` to your `.gitignore`.

---

## Step 2 — Create a Supabase Database

Supabase provides a hosted PostgreSQL database with built-in security. Your database will be encrypted in transit (SSL) and at rest, and is never directly accessible from the public internet.

### Create a Supabase project

1. Go to https://supabase.com and click **Start your project** → sign up or log in.

2. Click **New project**.

3. Fill in the form:
   - **Organization:** your personal organization (created automatically)
   - **Project name:** `glutenfree-va`
   - **Database password:** Click **Generate a password** and copy it somewhere safe (a password manager or a notes app). You will need it in a moment. Do not use a simple password — use the generated one.
   - **Region:** Select **US East (N. Virginia)** — this is geographically close to Mechanicsville, VA
   - Click **Create new project**

4. Wait 1–2 minutes while Supabase sets up your database. The dashboard will show a loading spinner.

### Get your connection strings

Once the project is ready:

1. In the left sidebar, click **Project Settings** (the gear icon at the bottom).
2. Click **Database** in the settings menu.
3. Scroll down to the **Connection string** section.
4. You will see a dropdown set to **URI**. You need two connection strings:

   **Pooled connection (for the live app):**
   - In the dropdown, select **Transaction** mode
   - The connection string will look like:
     `postgresql://postgres.[ref]:[YOUR-PASSWORD]@aws-0-us-east-1.pooler.supabase.com:6543/postgres`
   - Note the port: **6543**
   - Copy this string and paste your actual password where it says `[YOUR-PASSWORD]`
   - Save it — this is your `DATABASE_URL` for production

   **Direct connection (for running migrations):**
   - In the dropdown, select **Session** mode  
   - The port will change to **5432**
   - Copy this string and paste your actual password
   - Save it — this is your `DIRECT_URL` for running migrations

> Keep these connection strings private. Anyone with a connection string can read and write your database.

---

## Step 3 — Run Migrations on the Supabase Database

You need to create the same tables in Supabase that you have locally. You do this by running `prisma migrate deploy` from your computer, pointed at the Supabase database.

### Update your local `.env` temporarily

Open your local `.env` file and replace the `DATABASE_URL` and `DIRECT_URL` values with your Supabase connection strings:

```env
DATABASE_URL="postgresql://postgres.[ref]:[YOUR-PASSWORD]@aws-0-us-east-1.pooler.supabase.com:6543/postgres?pgbouncer=true"
DIRECT_URL="postgresql://postgres.[ref]:[YOUR-PASSWORD]@aws-0-us-east-1.pooler.supabase.com:5432/postgres"
```

Add `?pgbouncer=true` to the end of the `DATABASE_URL` (the pooled one) — this tells Prisma it's behind a connection pooler.

> Your Google and Yelp API keys stay in `.env` as they are — you'll need them shortly.

### Run the migrations

Use `migrate:deploy` (not `migrate:dev`) when targeting a production database. This applies all existing migration files silently — no prompts, no schema drift checks.

```bash
pnpm --filter @gluten-free/db migrate:deploy
```

You should see output like:
```
Applying migration `20260101000000_initial_schema`
Applying migration `20260611163150_add_allergen_summary`
All migrations have been successfully applied.
```

Then seed the food categories into Supabase:

```bash
pnpm db:seed
```

You should see:
```
✓ Seeded 22 food categories
```

### Verify in Supabase

1. Go back to your Supabase project dashboard.
2. Click **Table Editor** in the left sidebar.
3. You should see tables like `Restaurant`, `FoodCategory`, `MenuItem`, etc. listed on the left.
4. Click on `FoodCategory` — you should see 22 rows (American, Italian, Mexican, etc.).

---

## Step 4 — Populate the Production Database with Restaurant Data

The scraper runs on your computer but will write data directly into the Supabase database (since your `.env` now points there).

```bash
pnpm scraper:run
```

This runs the full pipeline:
1. **Discovery** — searches a 70-point grid across Mechanicsville, Richmond, Short Pump and the wider metro using Google Places (and optionally Yelp). Expected result: **500–800 unique restaurants**.
2. **Menu scraping** — visits each restaurant's website with a headless browser to find the menu page.
3. **Classification** — HTML menus are classified with regex. If `ANTHROPIC_API_KEY` is set, Claude Haiku also classifies PDF menus (including scanned ones) and screenshots of near-empty or image-only pages; without the key those restaurants get no GF data. Expect a few dollars of Anthropic usage for a full run.

After classification, two more stages run:
- **Chains:** reads each national chain's allergen guide once and applies it to every location (needs `ANTHROPIC_API_KEY`). When nothing is labelled gluten-free, items with no wheat/gluten mark in the chain's allergen chart count as GF (`gfSource: "allergen_chart"`). Charts are read with Claude Sonnet, which costs a few cents per chart.
- **Reviews:** checks Google (and Yelp) reviews for gluten-free mentions on restaurants whose menu can't be scraped. Review text is never stored, only a verdict and a one-line summary. This uses some of the Google Places monthly credit (one Place Details call per restaurant checked).

This takes **20–45 minutes**. Let it finish completely.

When done, go to **Table Editor** in Supabase and click `Restaurant` — you should see hundreds of rows.

### Restore your local `.env` after scraping

Once the scraper finishes, switch your `.env` back to the local Docker database for day-to-day development:

```env
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/glutenfreedb"
DIRECT_URL="postgresql://postgres:postgres@localhost:5432/glutenfreedb"
```

> Use port **5433** instead if you set `POSTGRES_HOST_PORT=5433` to avoid a clash with a
> native PostgreSQL install. Remember to update **both** `.env` files — the root one and
> `packages/db/.env`, which is the one the Prisma CLI reads.

Keep the Supabase connection strings saved elsewhere (a notes app or password manager) for when you need to re-run the scraper in the future.

---

## Step 5 — Deploy to Vercel

Vercel will build and host the Next.js website. It automatically deploys whenever you push new code to GitHub.

### Create a Vercel account and import the project

1. Go to https://vercel.com and click **Sign Up** → choose **Continue with GitHub** so Vercel can access your repositories.

2. Once logged in, click **Add New** → **Project**.

3. You'll see a list of your GitHub repositories. Find `glutenfree-va` and click **Import**.

4. Vercel will auto-detect that it's a Next.js monorepo. You need to configure it correctly:

   - **Framework Preset:** Next.js (should be auto-detected)
   - **Root Directory:** Click **Edit** and type `apps/web` — this tells Vercel to build only the Next.js app, not the entire monorepo root
   - Leave **Build Command** and **Output Directory** as their defaults

5. **Do not click Deploy yet** — you need to add environment variables first (next step).

---

## Step 6 — Add Environment Variables in Vercel

This is the most security-critical step. You are telling the hosted server what credentials to use. These values are stored encrypted by Vercel and are only ever available to your server-side code — they are never sent to the browser.

On the same Vercel import screen, scroll down to the **Environment Variables** section.

Add these three variables one at a time by typing the name in the left field and the value in the right field:

### Variable 1 — DATABASE_URL

- **Name:** `DATABASE_URL`
- **Value:** Your Supabase **pooled** connection string (port 6543, with `?pgbouncer=true` at the end)
  ```
  postgresql://postgres.[ref]:[YOUR-PASSWORD]@aws-0-us-east-1.pooler.supabase.com:6543/postgres?pgbouncer=true
  ```
- **Environments:** Check **Production** only (uncheck Preview and Development)

### Variable 2 — DIRECT_URL

- **Name:** `DIRECT_URL`
- **Value:** Your Supabase **direct** connection string (port 5432)
  ```
  postgresql://postgres.[ref]:[YOUR-PASSWORD]@aws-0-us-east-1.pooler.supabase.com:5432/postgres
  ```
- **Environments:** Check **Production** only

### Variable 3 — NEXT_PUBLIC_APP_URL

- **Name:** `NEXT_PUBLIC_APP_URL`
- **Value:** You don't know the URL yet — Vercel assigns one after deployment. For now, type:
  ```
  https://glutenfree-va.vercel.app
  ```
  You can update this after deployment once you know the exact URL.
- **Environments:** Check **Production** only

### What NOT to add

> Do NOT add `GOOGLE_PLACES_API_KEY`, `YELP_API_KEY`, `ANTHROPIC_API_KEY`, or `POSTGRES_HOST_PORT` to Vercel. `POSTGRES_HOST_PORT` only controls the local Docker port mapping and is meaningless in production. The live website does not use any of them — they are only needed when you run the scraper locally. Adding them to Vercel would expose them unnecessarily and could result in unexpected charges if someone found a way to trigger the scraper remotely.

---

## Step 7 — Deploy

Click **Deploy**. Vercel will:
1. Pull your code from GitHub
2. Install dependencies with pnpm
3. Build the Next.js app
4. Deploy it to their global network

This takes about 2–3 minutes. You'll see a live build log.

When it finishes, you'll see a **Congratulations** screen with your live URL, something like:
```
https://glutenfree-va.vercel.app
```

Click **Visit** to open your live site.

### Update NEXT_PUBLIC_APP_URL

Now that you know the real URL:

1. In Vercel, go to your project → **Settings** → **Environment Variables**.
2. Click the pencil icon next to `NEXT_PUBLIC_APP_URL`.
3. Update the value to match your actual URL exactly (no trailing slash).
4. Go to **Deployments** → click the three dots on the latest deployment → **Redeploy**.

---

## Step 8 — Verify the Live Site

Open your live URL and run through this checklist:

| Check | What to do | Expected result |
|---|---|---|
| Site loads | Open the URL | Green hero section + cuisine grid appears |
| Restaurant data | Click any cuisine card | List of restaurants shows |
| GF item pills | Look at a restaurant card with GF items | Small green/amber pill tags with item names below the GF badge |
| GF filter | Click "Gluten Free" | Only GF restaurants shown |
| Restaurant detail | Click a restaurant card | Detail page with full menu, GF items highlighted in green, GFO in amber |
| HTTPS | Check the browser address bar | Padlock icon (🔒) — URL starts with `https://` |
| Security headers | See note below | Headers present in response |

**Checking security headers:**
1. Open the site in Chrome or Firefox
2. Press `F12` to open developer tools → click the **Network** tab
3. Reload the page → click on the first request (the HTML document)
4. Click the **Headers** tab → scroll down to **Response Headers**
5. You should see entries for `x-frame-options`, `x-content-type-options`, `referrer-policy`, `permissions-policy`, and `content-security-policy`

---

## Sharing the Site

Once it's live, just send people the Vercel URL. No login is required to view the site.

If you want a custom domain name (like `glutenfreeVA.com`) instead of the `.vercel.app` URL:
1. Buy a domain from a registrar like Namecheap or Porkbun (usually $10–15/year)
2. In Vercel → **Settings** → **Domains** → add your domain and follow the DNS setup instructions

---

## Keeping the Data Fresh

Restaurant menus change over time. To refresh the data:

1. Temporarily update your local `.env` to point to the Supabase database (Step 4 above)
2. Run the scraper:
   ```bash
   pnpm scraper:run
   ```
3. Switch `.env` back to the local Docker database when done

The scraper uses `upsert` (update-or-insert), so running it again will update existing restaurants and add new ones — it will not create duplicates.

`pnpm scraper:run` only re-scrapes menus still marked `pending`. To refresh restaurants that already have data, or retry failures, use the scrape-stage flags `--retry-failed` or `--ids-file <path>` (see LOCAL_SETUP.md → "Re-scraping specific restaurants").

---

## What to Do If You Push New Code

Whenever you make changes to the website and push to GitHub, Vercel automatically redeploys:

```bash
git add .
git commit -m "describe your change here"
git push
```

Vercel detects the push and rebuilds the site. The new version is usually live within 2 minutes.

---

## Security Summary

Here is a complete list of what protects this site and its users:

| Protection | Where it comes from | What it prevents |
|---|---|---|
| HTTPS (SSL/TLS) | Vercel — automatic, always on | Anyone snooping on network traffic seeing the data |
| Security headers | `apps/web/next.config.ts` | Clickjacking, MIME sniffing, data leakage, unauthorized resource loading |
| Server-side database access | Next.js Server Components + Route Handlers | Browser code can never directly query the database |
| API keys stay local | Only in your `.env`, never in Vercel | Your Google, Yelp, and Anthropic keys can't be stolen from the server |
| Encrypted database connection | Supabase enforces SSL on all connections | Database traffic can't be intercepted |
| Private GitHub repository | Set during Step 1 | Source code is not publicly visible |
| Zod validation on API routes | `apps/web/app/api/*/route.ts` | Malformed or malicious query parameters are rejected before hitting the database |
| Parameterized queries | Prisma ORM | SQL injection attacks are impossible — Prisma never builds raw SQL strings from user input |
| No user accounts or passwords | By design | There is no login system, so no passwords can be leaked |

### What this site does NOT collect

- No user accounts, logins, or passwords
- No cookies (except any set automatically by Next.js for internal routing, which contain no personal data)
- No analytics or tracking scripts
- No user location data
- No payment information

Users can browse the site completely anonymously.

---

## Troubleshooting

### Build fails in Vercel with "Cannot find module @gluten-free/db"

Make sure the **Root Directory** in Vercel is set to `apps/web`. Go to **Settings** → **General** → **Root Directory** and set it to `apps/web`.

### Site loads but shows no restaurants

The `DATABASE_URL` environment variable in Vercel may be incorrect. Go to **Settings** → **Environment Variables**, double-check the value, and redeploy.

### "Invalid environment variables" error on the live site

One of the required environment variables is missing or has a typo. Check the Vercel environment variables match exactly what's documented in Step 6.

### Supabase connection times out during migrations

Make sure you're using the **direct** connection string (port 5432, not 6543) for `DIRECT_URL` when running `pnpm --filter @gluten-free/db migrate:deploy`. The pooled connection (port 6543) does not support migrations.

### The live site shows a security warning (no padlock)

Vercel provides HTTPS automatically. If you see a warning, you may have linked a custom domain incorrectly. Check the DNS settings in Vercel → **Settings** → **Domains**.
