import { prisma } from "@gluten-free/db";
import type { GooglePlacesResult, YelpBusinessResult } from "@gluten-free/types";
import { distance } from "fastest-levenshtein";
import { mapCategories } from "./categoryMapper.js";

// Three radius tiers — smaller radius = Google surfaces local restaurants instead of
// the same top-20 popular chains that dominate large-radius searches.
// Google caps at 20 results per call, so more grid cells is the only way to discover more.
const SUBURBAN_RADIUS_METERS = 8046; // ~5 miles — sparse suburb / county fringe
const URBAN_RADIUS_METERS = 1600;    // ~1 mile — commercial corridors and neighborhoods
const DENSE_RADIUS_METERS = 800;     // ~0.5 miles — highest-density blocks (downtown, Carytown, Short Pump)

// Prisma upsert on googlePlaceId handles deduplication across overlapping cells automatically.
const SEARCH_GRID: ReadonlyArray<{ latitude: number; longitude: number; radiusMeters?: number }> = [
  // ── Mechanicsville & Hanover County ───────────────────────────────────────
  { latitude: 37.6135, longitude: -77.3641, radiusMeters: URBAN_RADIUS_METERS },   // Mechanicsville Route 360 center
  { latitude: 37.6200, longitude: -77.3350, radiusMeters: URBAN_RADIUS_METERS },   // Mechanicsville east / Cold Harbor Rd
  { latitude: 37.6050, longitude: -77.4050, radiusMeters: URBAN_RADIUS_METERS },   // Mechanicsville west / Laburnum Ave
  { latitude: 37.6680, longitude: -77.3800, radiusMeters: URBAN_RADIUS_METERS },   // Atlee / Elmont Road
  { latitude: 37.7000, longitude: -77.4000, radiusMeters: URBAN_RADIUS_METERS },   // Virginia Center Commons / I-295 N
  { latitude: 37.7559, longitude: -77.4799, radiusMeters: URBAN_RADIUS_METERS },   // Ashland downtown
  { latitude: 37.7300, longitude: -77.3600, radiusMeters: SUBURBAN_RADIUS_METERS }, // Hanover outer / rural fringe

  // ── Downtown Richmond dense core (800 m radius) ───────────────────────────
  { latitude: 37.5407, longitude: -77.4450, radiusMeters: DENSE_RADIUS_METERS },   // Monroe Ward / Broad & Belvidere
  { latitude: 37.5407, longitude: -77.4300, radiusMeters: DENSE_RADIUS_METERS },   // Downtown core / City Hall area
  { latitude: 37.5407, longitude: -77.4150, radiusMeters: DENSE_RADIUS_METERS },   // Shockoe area west
  { latitude: 37.5500, longitude: -77.4450, radiusMeters: DENSE_RADIUS_METERS },   // VCU / Jackson Ward west
  { latitude: 37.5500, longitude: -77.4300, radiusMeters: DENSE_RADIUS_METERS },   // Jackson Ward east / Broad St
  { latitude: 37.5550, longitude: -77.4160, radiusMeters: DENSE_RADIUS_METERS },   // Broad St NE / Highland Park gateway
  { latitude: 37.5270, longitude: -77.4450, radiusMeters: DENSE_RADIUS_METERS },   // Manchester west
  { latitude: 37.5270, longitude: -77.4300, radiusMeters: DENSE_RADIUS_METERS },   // Manchester east / Hull St

  // ── Church Hill / Shockoe / East End ──────────────────────────────────────
  { latitude: 37.5480, longitude: -77.4050, radiusMeters: URBAN_RADIUS_METERS },   // Shockoe Bottom east
  { latitude: 37.5346, longitude: -77.4026, radiusMeters: URBAN_RADIUS_METERS },   // Church Hill center
  { latitude: 37.5237, longitude: -77.3900, radiusMeters: URBAN_RADIUS_METERS },   // Fulton / Fulton Hill

  // ── VCU / Oregon Hill ─────────────────────────────────────────────────────
  { latitude: 37.5530, longitude: -77.4580, radiusMeters: URBAN_RADIUS_METERS },   // VCU Monroe Park / Broad & Lombardy
  { latitude: 37.5350, longitude: -77.4580, radiusMeters: URBAN_RADIUS_METERS },   // Oregon Hill / Belvidere

  // ── Carytown / Museum District / Fan (800 m radius) ───────────────────────
  { latitude: 37.5565, longitude: -77.4980, radiusMeters: DENSE_RADIUS_METERS },   // Carytown west / Nansemond St
  { latitude: 37.5565, longitude: -77.4841, radiusMeters: DENSE_RADIUS_METERS },   // Carytown center
  { latitude: 37.5565, longitude: -77.4700, radiusMeters: DENSE_RADIUS_METERS },   // Museum District
  { latitude: 37.5650, longitude: -77.4841, radiusMeters: DENSE_RADIUS_METERS },   // Westhampton / Libbie & Grove
  { latitude: 37.5640, longitude: -77.4680, radiusMeters: DENSE_RADIUS_METERS },   // Fan north / Roseneath Rd
  { latitude: 37.5490, longitude: -77.4700, radiusMeters: DENSE_RADIUS_METERS },   // Fan south / Park Ave

  // ── Scott's Addition / Fan transition (800 m radius) ─────────────────────
  { latitude: 37.5585, longitude: -77.4610, radiusMeters: DENSE_RADIUS_METERS },   // Scott's Addition center
  { latitude: 37.5580, longitude: -77.4490, radiusMeters: DENSE_RADIUS_METERS },   // Scott's Addition east / Boulevard
  { latitude: 37.5530, longitude: -77.4540, radiusMeters: DENSE_RADIUS_METERS },   // Broad & Meadow

  // ── Northside / Lakeside / Ginter Park ────────────────────────────────────
  { latitude: 37.5650, longitude: -77.4400, radiusMeters: URBAN_RADIUS_METERS },   // Broad & Hermitage
  { latitude: 37.5750, longitude: -77.4500, radiusMeters: URBAN_RADIUS_METERS },   // Lakeside
  { latitude: 37.5900, longitude: -77.4450, radiusMeters: URBAN_RADIUS_METERS },   // Bryan Park / Northside
  { latitude: 37.6050, longitude: -77.4200, radiusMeters: URBAN_RADIUS_METERS },   // Chamberlayne Ave N / Azalea Ave
  { latitude: 37.5800, longitude: -77.4200, radiusMeters: URBAN_RADIUS_METERS },   // Ginter Park / Seminary Ave
  { latitude: 37.5700, longitude: -77.4950, radiusMeters: URBAN_RADIUS_METERS },   // Willow Lawn / Libbie Ave commercial

  // ── South Side Richmond ───────────────────────────────────────────────────
  { latitude: 37.5100, longitude: -77.4800, radiusMeters: URBAN_RADIUS_METERS },   // Forest Hill / W Blvd
  { latitude: 37.5100, longitude: -77.4500, radiusMeters: URBAN_RADIUS_METERS },   // Stratford Hills / Westover Hills
  { latitude: 37.4950, longitude: -77.4600, radiusMeters: URBAN_RADIUS_METERS },   // Midlothian Tpke / Jefferson Davis Hwy

  // ── Chesterfield County ───────────────────────────────────────────────────
  { latitude: 37.4900, longitude: -77.5100, radiusMeters: URBAN_RADIUS_METERS },   // Robious Road / Bon Air
  { latitude: 37.4700, longitude: -77.5600, radiusMeters: URBAN_RADIUS_METERS },   // Midlothian Village / Route 60
  { latitude: 37.4500, longitude: -77.5700, radiusMeters: URBAN_RADIUS_METERS },   // Midlothian south / Hull Street
  { latitude: 37.4300, longitude: -77.4600, radiusMeters: URBAN_RADIUS_METERS },   // Chesterfield Courthouse / Midlothian Tpke
  { latitude: 37.4100, longitude: -77.4800, radiusMeters: URBAN_RADIUS_METERS },   // Brandermill / Swift Creek
  { latitude: 37.3600, longitude: -77.4400, radiusMeters: URBAN_RADIUS_METERS },   // Chester commercial strip
  { latitude: 37.2400, longitude: -77.4100, radiusMeters: SUBURBAN_RADIUS_METERS }, // Colonial Heights outer

  // ── Short Pump / West End dense grid (800 m radius) ──────────────────────
  { latitude: 37.6500, longitude: -77.5600, radiusMeters: DENSE_RADIUS_METERS },   // Short Pump Town Center
  { latitude: 37.6500, longitude: -77.5450, radiusMeters: DENSE_RADIUS_METERS },   // Short Pump east / W Broad & Pump Rd
  { latitude: 37.6500, longitude: -77.5750, radiusMeters: DENSE_RADIUS_METERS },   // Short Pump west
  { latitude: 37.6620, longitude: -77.5600, radiusMeters: DENSE_RADIUS_METERS },   // Short Pump north
  { latitude: 37.6380, longitude: -77.5600, radiusMeters: DENSE_RADIUS_METERS },   // Short Pump south / Cox Rd

  // ── West End / Patterson Ave / Parham Rd corridor ─────────────────────────
  { latitude: 37.6350, longitude: -77.5400, radiusMeters: URBAN_RADIUS_METERS },   // Gayton Rd / Three Chopt Rd
  { latitude: 37.6200, longitude: -77.5300, radiusMeters: URBAN_RADIUS_METERS },   // West Broad / Glenside Dr
  { latitude: 37.6100, longitude: -77.5500, radiusMeters: URBAN_RADIUS_METERS },   // Parham Rd / Ridgefield Pkwy
  { latitude: 37.6650, longitude: -77.5900, radiusMeters: URBAN_RADIUS_METERS },   // Broad & Pouncey Tract N
  { latitude: 37.5900, longitude: -77.5300, radiusMeters: URBAN_RADIUS_METERS },   // Patterson Ave / Parham Rd
  { latitude: 37.5750, longitude: -77.5100, radiusMeters: URBAN_RADIUS_METERS },   // Parham Rd south / Horsepen Rd
  { latitude: 37.6050, longitude: -77.5500, radiusMeters: URBAN_RADIUS_METERS },   // W Broad Henrico / Regency area
  { latitude: 37.6150, longitude: -77.5700, radiusMeters: URBAN_RADIUS_METERS },   // John Rolfe Pkwy / N Gayton Rd

  // ── Innsbrook / Glen Allen / I-295 N corridor ─────────────────────────────
  { latitude: 37.6648, longitude: -77.5459, radiusMeters: URBAN_RADIUS_METERS },   // Innsbrook office / restaurant park
  { latitude: 37.6800, longitude: -77.5200, radiusMeters: URBAN_RADIUS_METERS },   // Glen Allen center
  { latitude: 37.6950, longitude: -77.5000, radiusMeters: URBAN_RADIUS_METERS },   // Glen Allen north / Hungary Rd
  { latitude: 37.6700, longitude: -77.4700, radiusMeters: URBAN_RADIUS_METERS },   // Hungary Spring / Chamberlayne N
  { latitude: 37.6500, longitude: -77.4900, radiusMeters: URBAN_RADIUS_METERS },   // Dumbarton / I-295 interchange
  { latitude: 37.6350, longitude: -77.5100, radiusMeters: URBAN_RADIUS_METERS },   // Staples Mill / Glenside Dr S

  // ── Henrico East / Sandston / Varina ──────────────────────────────────────
  { latitude: 37.5500, longitude: -77.3600, radiusMeters: URBAN_RADIUS_METERS },   // Henrico east / Airport Rd
  { latitude: 37.5101, longitude: -77.3112, radiusMeters: URBAN_RADIUS_METERS },   // Sandston
  { latitude: 37.4980, longitude: -77.3300, radiusMeters: SUBURBAN_RADIUS_METERS }, // Varina (sparse)
] as const;

// ─── Google Places API ─────────────────────────────────────────────────────────

const GOOGLE_NEARBY_URL = "https://places.googleapis.com/v1/places:searchNearby";
const GOOGLE_FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.location",
  "places.websiteUri",
  "places.nationalPhoneNumber",
  "places.rating",
  "places.userRatingCount",
  "places.priceLevel",
  "places.primaryType",
  "places.types",
].join(",");

async function fetchGooglePlaces(
  apiKey: string,
  center: { latitude: number; longitude: number; radiusMeters?: number },
): Promise<GooglePlacesResult[]> {
  const radius = center.radiusMeters ?? SUBURBAN_RADIUS_METERS;
  const places: GooglePlacesResult[] = [];
  let pageToken: string | undefined;

  do {
    const body: Record<string, unknown> = {
      includedPrimaryTypes: [
        "restaurant",
        "meal_takeaway",
        "meal_delivery",
        "cafe",
        "coffee_shop",
        "bakery",
        "bar",
        "fast_food_restaurant",
      ],
      maxResultCount: 20,
      locationRestriction: {
        circle: {
          center: { latitude: center.latitude, longitude: center.longitude },
          radius,
        },
      },
    };

    if (pageToken) body["pageToken"] = pageToken;

    const res = await fetch(GOOGLE_NEARBY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": GOOGLE_FIELD_MASK,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Google Places API error ${res.status}: ${text}`);
    }

    const json = (await res.json()) as {
      places?: GooglePlacesResult[];
      nextPageToken?: string;
    };

    places.push(...(json.places ?? []));
    pageToken = json.nextPageToken;

    if (pageToken) await sleep(500);
  } while (pageToken);

  return places;
}

// ─── Yelp Fusion API (optional) ───────────────────────────────────────────────

const YELP_SEARCH_URL = "https://api.yelp.com/v3/businesses/search";
const YELP_RADIUS_METERS = 32186; // Yelp uses a single search, keep the full 20-mile radius

async function fetchYelpBusinesses(apiKey: string): Promise<YelpBusinessResult[]> {
  const businesses: YelpBusinessResult[] = [];
  let offset = 0;
  const limit = 50;

  while (true) {
    const params = new URLSearchParams({
      location: "Mechanicsville, VA",
      radius: String(YELP_RADIUS_METERS),
      categories: "restaurants",
      limit: String(limit),
      offset: String(offset),
    });

    const res = await fetch(`${YELP_SEARCH_URL}?${params}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Yelp API error ${res.status}: ${text}`);
    }

    const json = (await res.json()) as {
      businesses: YelpBusinessResult[];
      total: number;
    };

    businesses.push(...json.businesses);
    offset += limit;

    if (offset >= json.total || json.businesses.length < limit) break;

    await sleep(200);
  }

  return businesses;
}

// ─── Address Parsing ───────────────────────────────────────────────────────────

interface ParsedAddress {
  city: string;
  state: string;
  zipCode: string | null;
}

// Parses city, state, and zip from a Google formattedAddress.
// Google's US format is: "123 Main St, Richmond, VA 23220, USA"
// Splitting on commas gives: ["123 Main St", " Richmond", " VA 23220", " USA"]
function parseAddress(formattedAddress: string): ParsedAddress {
  const parts = formattedAddress.split(",").map((s) => s.trim());

  // Need at least: [street, city, state+zip, country]
  if (parts.length >= 4) {
    const city = parts[parts.length - 3] ?? "Mechanicsville";
    const stateZipPart = parts[parts.length - 2] ?? "";
    const match = stateZipPart.match(/^([A-Z]{2})\s*(\d{5})?/);
    return {
      city,
      state: match?.[1] ?? "VA",
      zipCode: match?.[2] ?? null,
    };
  }

  // Shorter addresses (e.g. "Mechanicsville, VA 23116, USA")
  if (parts.length === 3) {
    const city = parts[0] ?? "Mechanicsville";
    const stateZipPart = parts[1] ?? "";
    const match = stateZipPart.match(/^([A-Z]{2})\s*(\d{5})?/);
    return {
      city,
      state: match?.[1] ?? "VA",
      zipCode: match?.[2] ?? null,
    };
  }

  return { city: "Mechanicsville", state: "VA", zipCode: null };
}

// ─── Matching & Deduplication ──────────────────────────────────────────────────

function normalizeForMatch(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9\s]/g, "").trim();
}

function isFuzzyMatch(nameA: string, nameB: string, threshold = 0.75): boolean {
  const a = normalizeForMatch(nameA);
  const b = normalizeForMatch(nameB);
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return true;
  const similarity = 1 - distance(a, b) / maxLen;
  return similarity >= threshold;
}

function findYelpMatch(
  googlePlace: GooglePlacesResult,
  yelpBusinesses: YelpBusinessResult[],
): YelpBusinessResult | undefined {
  return yelpBusinesses.find((yelp) =>
    isFuzzyMatch(googlePlace.displayName.text, yelp.name),
  );
}

// ─── Slug Generation ───────────────────────────────────────────────────────────

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .trim();
}

async function uniqueSlug(base: string): Promise<string> {
  let slug = slugify(base);
  let suffix = 0;

  while (true) {
    const candidate = suffix === 0 ? slug : `${slug}-${suffix}`;
    const existing = await prisma.restaurant.findUnique({ where: { slug: candidate } });
    if (!existing) return candidate;
    suffix++;
  }
}

// ─── Price Level Mapping ───────────────────────────────────────────────────────

function parsePriceLevel(googleLevel?: string, yelpPrice?: string): number | null {
  if (googleLevel) {
    const map: Record<string, number> = {
      PRICE_LEVEL_FREE: 1,
      PRICE_LEVEL_INEXPENSIVE: 1,
      PRICE_LEVEL_MODERATE: 2,
      PRICE_LEVEL_EXPENSIVE: 3,
      PRICE_LEVEL_VERY_EXPENSIVE: 4,
    };
    return map[googleLevel] ?? null;
  }
  if (yelpPrice) return yelpPrice.length; // "$" → 1, "$$" → 2, etc.
  return null;
}

// ─── Main Discovery Function ───────────────────────────────────────────────────

export async function runDiscovery(): Promise<void> {
  const googleApiKey = process.env["GOOGLE_PLACES_API_KEY"];
  const yelpApiKey = process.env["YELP_API_KEY"];

  if (!googleApiKey) throw new Error("GOOGLE_PLACES_API_KEY is not set in .env");

  console.log("Stage 1: Fetching restaurants from Google Places API...");
  console.log(`  Searching ${SEARCH_GRID.length} grid points (radius: 0.5 mi dense / 1 mi urban / 5 mi suburban)...`);

  const seenIds = new Set<string>();
  const allPlaces: GooglePlacesResult[] = [];

  for (const [i, center] of SEARCH_GRID.entries()) {
    const radiusKm = ((center.radiusMeters ?? SUBURBAN_RADIUS_METERS) / 1000).toFixed(1);
    console.log(
      `  Grid point ${i + 1}/${SEARCH_GRID.length}: ${center.latitude.toFixed(4)}, ${center.longitude.toFixed(4)} (r=${radiusKm}km)`,
    );
    const batch = await fetchGooglePlaces(googleApiKey, center);
    let newCount = 0;
    for (const place of batch) {
      if (!seenIds.has(place.id)) {
        seenIds.add(place.id);
        allPlaces.push(place);
        newCount++;
      }
    }
    console.log(
      `    → ${batch.length} returned, ${newCount} new (${allPlaces.length} total unique)`,
    );
    if (i < SEARCH_GRID.length - 1) await sleep(300);
  }

  console.log(`  Found ${allPlaces.length} unique places from Google`);

  // Yelp is optional — enriches cuisine categorization when available
  let yelpBusinesses: YelpBusinessResult[] = [];
  if (yelpApiKey) {
    console.log("Stage 1: Fetching restaurants from Yelp Fusion API...");
    yelpBusinesses = await fetchYelpBusinesses(yelpApiKey);
    console.log(`  Found ${yelpBusinesses.length} businesses from Yelp`);
  } else {
    console.log("Stage 1: YELP_API_KEY not set — skipping Yelp enrichment.");
    console.log("  Cuisine categories will use Google primaryType instead.");
  }

  let upserted = 0;

  for (const place of allPlaces) {
    const yelpMatch = yelpApiKey ? findYelpMatch(place, yelpBusinesses) : undefined;
    const yelpAliases = yelpMatch?.categories.map((c) => c.alias) ?? [];

    const categories = mapCategories(
      yelpAliases,
      place.primaryType,
      place.displayName.text,
    );

    const slug = await uniqueSlug(place.displayName.text);
    const priceLevel = parsePriceLevel(place.priceLevel, yelpMatch?.price);
    const { city, state, zipCode } = parseAddress(place.formattedAddress);

    await prisma.$transaction(async (tx) => {
      const restaurant = await tx.restaurant.upsert({
        where: { googlePlaceId: place.id },
        update: {
          name: place.displayName.text,
          address: place.formattedAddress,
          city,
          state,
          zipCode,
          latitude: place.location.latitude,
          longitude: place.location.longitude,
          websiteUrl: place.websiteUri ?? null,
          phone: place.nationalPhoneNumber ?? null,
          googleRating: place.rating ?? null,
          googleReviewCount: place.userRatingCount ?? 0,
          priceLevel,
          ...(yelpMatch && {
            yelpBusinessId: yelpMatch.id,
            yelpRating: yelpMatch.rating,
            yelpReviewCount: yelpMatch.review_count,
          }),
          updatedAt: new Date(),
        },
        create: {
          googlePlaceId: place.id,
          yelpBusinessId: yelpMatch?.id ?? null,
          name: place.displayName.text,
          slug,
          address: place.formattedAddress,
          city,
          state,
          zipCode,
          latitude: place.location.latitude,
          longitude: place.location.longitude,
          phone: place.nationalPhoneNumber ?? null,
          websiteUrl: place.websiteUri ?? null,
          googleRating: place.rating ?? null,
          googleReviewCount: place.userRatingCount ?? 0,
          yelpRating: yelpMatch?.rating ?? null,
          yelpReviewCount: yelpMatch?.review_count ?? 0,
          priceLevel,
        },
      });

      // Upsert category associations
      for (const mapping of categories) {
        const category = await tx.foodCategory.findUnique({
          where: { slug: mapping.slug },
        });
        if (!category) continue;

        await tx.restaurantCategory.upsert({
          where: {
            restaurantId_categoryId: {
              restaurantId: restaurant.id,
              categoryId: category.id,
            },
          },
          update: { isPrimary: mapping.isPrimary, source: mapping.source },
          create: {
            restaurantId: restaurant.id,
            categoryId: category.id,
            isPrimary: mapping.isPrimary,
            source: mapping.source,
          },
        });
      }

      // Log the discovery
      await tx.scrapeLog.create({
        data: {
          restaurantId: restaurant.id,
          scrapeType: "api_discovery",
          status: "success",
          itemsFound: 1,
        },
      });
    });

    upserted++;
  }

  console.log(`✓ Stage 1 complete: ${upserted} restaurants upserted`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
