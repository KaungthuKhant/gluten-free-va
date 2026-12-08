// ─── Enums ────────────────────────────────────────────────────────────────────

export type ScrapeStatus = "pending" | "scraped" | "failed" | "no_website";
export type CategorySource = "google" | "yelp" | "inferred";
// chain_guide: brand-wide allergen guide applied to every location of a chain
// allergen_chart: no wheat/gluten marked in a chain's allergen matrix (not labelled GF by the chain)
// reviews: GF mentioned in customer reviews (weaker signal; nothing on the menu)
export type GfSource = "menu_scrape" | "api_attribute" | "chain_guide" | "allergen_chart" | "reviews";
// pdf_menu: classified from a PDF by Claude; screenshot: classified from page screenshots by Claude
export type ScrapeType =
  | "menu_page"
  | "homepage"
  | "api_discovery"
  | "pdf_menu"
  | "screenshot"
  | "chain_guide"
  | "reviews";
export type ScrapeResultStatus = "success" | "failed" | "blocked" | "timeout";

// ─── Domain Models ─────────────────────────────────────────────────────────────

export interface FoodCategory {
  id: number;
  name: string;
  slug: string;
  iconEmoji: string | null;
  displayOrder: number;
}

export interface MenuItem {
  id: string;
  restaurantId: string;
  name: string;
  description: string | null;
  section: string | null;
  price: number | null;
  isGlutenFree: boolean;
  isGlutenFreeOption: boolean;
  allergenNotes: string | null;
  createdAt: string; // ISO string in API responses
}

export interface Restaurant {
  id: string;
  googlePlaceId: string;
  yelpBusinessId: string | null;
  name: string;
  slug: string;
  address: string;
  city: string;
  state: string;
  zipCode: string | null;
  latitude: number;
  longitude: number;
  phone: string | null;
  websiteUrl: string | null;
  googleRating: number | null;
  googleReviewCount: number;
  yelpRating: number | null;
  yelpReviewCount: number;
  priceLevel: number | null;
  hasGlutenFree: boolean;
  hasGlutenFreeOption: boolean;
  gfConfidence: number;
  gfSource: GfSource | null;
  // Plain-English note on where the GF info came from (Claude-written; never review text)
  allergenSummary: string | null;
  scrapeStatus: ScrapeStatus;
  lastScrapedAt: string | null;
  createdAt: string;
  updatedAt: string;
  categories?: RestaurantCategoryWithDetails[];
  menuItems?: MenuItem[];
}

export interface RestaurantCategoryWithDetails {
  categoryId: number;
  isPrimary: boolean;
  source: CategorySource;
  category: FoodCategory;
}

// ─── API Request / Response Types ─────────────────────────────────────────────

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface ApiResponse<T> {
  data: T;
  meta?: PaginationMeta;
}

export interface RestaurantListItem
  extends Omit<Restaurant, "menuItems" | "scrapeLogs"> {
  categories: RestaurantCategoryWithDetails[];
  _count?: { menuItems: number };
  menuItems?: Pick<MenuItem, "name" | "isGlutenFree" | "isGlutenFreeOption">[];
}

export interface RestaurantDetail extends Restaurant {
  menuItems: MenuItem[];
  categories: RestaurantCategoryWithDetails[];
}

export interface CategoryWithCount extends FoodCategory {
  restaurantCount: number;
}

// ─── Query Param Types ─────────────────────────────────────────────────────────

export interface RestaurantQueryParams {
  category?: string; // category slug
  gf?: boolean; // hasGlutenFree = true
  gfo?: boolean; // hasGlutenFreeOption = true (includes GF)
  q?: string; // text search on name
  page?: number;
  pageSize?: number;
}

export interface SearchQueryParams {
  q: string;
  gf?: boolean;
  gfo?: boolean;
  category?: string;
}

// ─── Scraper Types ─────────────────────────────────────────────────────────────

export interface GooglePlacesResult {
  id: string;
  displayName: { text: string };
  formattedAddress: string;
  location: { latitude: number; longitude: number };
  websiteUri?: string;
  nationalPhoneNumber?: string;
  rating?: number;
  userRatingCount?: number;
  priceLevel?: string;
  primaryType?: string;
  types?: string[];
}

export interface YelpBusinessResult {
  id: string;
  name: string;
  location: { address1: string; city: string; state: string; zip_code: string };
  coordinates: { latitude: number; longitude: number };
  categories: Array<{ alias: string; title: string }>;
  rating: number;
  review_count: number;
  price?: string;
  phone: string;
  url: string;
  attributes?: {
    dietary_restrictions?: Record<string, boolean>;
  };
}

export interface ClassifierResult {
  hasGlutenFree: boolean;
  hasGlutenFreeOption: boolean;
  confidence: number;
  source: GfSource;
  allergenSummary?: string; // populated by Claude when menu is a PDF
  items: Array<{
    name: string;
    section: string | null;
    isGlutenFree: boolean;
    isGlutenFreeOption: boolean;
    rawText: string;
  }>;
}
