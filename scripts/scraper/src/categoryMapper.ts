// Maps Yelp category aliases and Google primaryType values to our FoodCategory slugs.
// Priority: Yelp alias → Google primaryType → name inference → default "american"

const YELP_ALIAS_MAP: Record<string, string> = {
  // American
  newamerican: "american",
  tradamerican: "american",
  american: "american",
  southern: "american",
  comfort: "american",
  diners: "american",
  hotdogs: "american",
  // Italian
  italian: "italian",
  pizza: "pizza",
  // Mexican
  mexican: "mexican",
  tex_mex: "mexican",
  tacos: "mexican",
  // Chinese
  chinese: "chinese",
  dimsum: "chinese",
  // Japanese
  japanese: "japanese",
  sushi: "japanese",
  ramen: "japanese",
  // Thai
  thai: "thai",
  // Indian
  indpak: "indian",
  indian: "indian",
  // Mediterranean
  mediterranean: "mediterranean",
  // BBQ
  bbq: "bbq",
  smokehouse: "bbq",
  // Seafood
  seafood: "seafood",
  fishnchips: "seafood",
  // Burgers
  burgers: "burgers",
  // Sandwiches
  sandwiches: "sandwiches",
  delis: "sandwiches",
  cheesesteaks: "sandwiches",
  // Breakfast & Brunch
  breakfast_brunch: "breakfast-brunch",
  waffles: "breakfast-brunch",
  // Desserts & Bakery
  desserts: "desserts-bakery",
  bakeries: "desserts-bakery",
  icecream: "desserts-bakery",
  gelato: "desserts-bakery",
  donuts: "desserts-bakery",
  // Cafe & Coffee
  cafes: "cafe-coffee",
  coffee: "cafe-coffee",
  // Bar & Pub
  bars: "bar-pub",
  pubs: "bar-pub",
  sportsbars: "bar-pub",
  // Korean
  korean: "korean",
  // Vietnamese
  vietnamese: "vietnamese",
  pho: "vietnamese",
  // Latin American
  latin: "latin-american",
  cuban: "latin-american",
  colombian: "latin-american",
  peruvian: "latin-american",
  // Middle Eastern
  mideastern: "middle-eastern",
  lebanese: "middle-eastern",
  halal: "middle-eastern",
  falafel: "middle-eastern",
  // Greek
  greek: "greek",
};

const GOOGLE_TYPE_MAP: Record<string, string> = {
  italian_restaurant: "italian",
  mexican_restaurant: "mexican",
  chinese_restaurant: "chinese",
  japanese_restaurant: "japanese",
  sushi_restaurant: "japanese",
  thai_restaurant: "thai",
  indian_restaurant: "indian",
  mediterranean_restaurant: "mediterranean",
  barbecue_restaurant: "bbq",
  seafood_restaurant: "seafood",
  hamburger_restaurant: "burgers",
  pizza_restaurant: "pizza",
  sandwich_shop: "sandwiches",
  breakfast_restaurant: "breakfast-brunch",
  brunch_restaurant: "breakfast-brunch",
  dessert_shop: "desserts-bakery",
  bakery: "desserts-bakery",
  cafe: "cafe-coffee",
  coffee_shop: "cafe-coffee",
  bar: "bar-pub",
  pub: "bar-pub",
  korean_restaurant: "korean",
  vietnamese_restaurant: "vietnamese",
  greek_restaurant: "greek",
  american_restaurant: "american",
};

// Infer category from restaurant name keywords as a last resort
const NAME_KEYWORDS: Array<[RegExp, string]> = [
  [/\b(pho|bun bo|banh mi)\b/i, "vietnamese"],
  [/\b(taqueria|tacos?|burrito)\b/i, "mexican"],
  [/\b(trattoria|ristorante|osteria|pizzeria)\b/i, "italian"],
  [/\b(sushi|ramen|izakaya|teriyaki)\b/i, "japanese"],
  [/\b(wok|dim sum|noodle house)\b/i, "chinese"],
  [/\b(curry|masala|tandoor)\b/i, "indian"],
  [/\b(gyro|souvlaki|taverna)\b/i, "greek"],
  [/\b(smokehouse|bbq|barbecue|pit)\b/i, "bbq"],
  [/\b(diner|grill|steakhouse)\b/i, "american"],
];

export interface CategoryMapping {
  slug: string;
  isPrimary: boolean;
  source: "yelp" | "google" | "inferred";
}

export function mapCategories(
  yelpAliases: string[],
  googlePrimaryType: string | undefined,
  restaurantName: string,
): CategoryMapping[] {
  const seen = new Set<string>();
  const results: CategoryMapping[] = [];

  // 1. Yelp aliases (highest fidelity)
  for (const alias of yelpAliases) {
    const slug = YELP_ALIAS_MAP[alias.toLowerCase()];
    if (slug && !seen.has(slug)) {
      seen.add(slug);
      results.push({ slug, isPrimary: results.length === 0, source: "yelp" });
    }
  }

  // 2. Google primaryType fallback
  if (googlePrimaryType) {
    const slug = GOOGLE_TYPE_MAP[googlePrimaryType.toLowerCase()];
    if (slug && !seen.has(slug)) {
      seen.add(slug);
      results.push({ slug, isPrimary: results.length === 0, source: "google" });
    }
  }

  // 3. Name-based inference as last resort
  if (results.length === 0) {
    for (const [pattern, slug] of NAME_KEYWORDS) {
      if (pattern.test(restaurantName) && !seen.has(slug)) {
        seen.add(slug);
        results.push({ slug, isPrimary: true, source: "inferred" });
        break;
      }
    }
  }

  // 4. Default to American for unclassified VA-area restaurants
  if (results.length === 0) {
    results.push({ slug: "american", isPrimary: true, source: "inferred" });
  }

  return results;
}
