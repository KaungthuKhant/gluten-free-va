import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ExternalLink, Phone, MapPin, Star, ArrowLeft } from "lucide-react";
import { prisma } from "@gluten-free/db";
import { GFBadge } from "@/components/restaurants/GFBadge";
import { MenuDisplay } from "@/components/restaurants/MenuSection";
import { Badge } from "@/components/ui/badge";
import { formatRating, formatPriceLevel } from "@/lib/utils";
import type { RestaurantDetail } from "@gluten-free/types";

export const revalidate = 3600;

interface Props {
  params: Promise<{ slug: string }>;
}

// React cache() deduplicates this within a single render — generateMetadata
// and the page component share one DB round-trip instead of two.
const getRestaurant = cache(async (slug: string): Promise<RestaurantDetail | null> => {
  const restaurant = await prisma.restaurant.findUnique({
    where: { slug },
    include: {
      menuItems: { orderBy: [{ section: "asc" }, { name: "asc" }] },
      categories: { include: { category: true }, orderBy: { isPrimary: "desc" } },
    },
  });
  return restaurant as RestaurantDetail | null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const restaurant = await getRestaurant(slug);
  if (!restaurant) return { title: "Restaurant Not Found" };
  return {
    title: restaurant.name,
    description: `Find out if ${restaurant.name} in ${restaurant.city}, ${restaurant.state} has gluten-free menu options.`,
  };
}

export default async function RestaurantDetailPage({ params }: Props) {
  const { slug } = await params;
  const restaurant = await getRestaurant(slug);

  if (!restaurant) notFound();

  const gfItemCount = restaurant.menuItems.filter((i) => i.isGlutenFree).length;
  const gfoItemCount = restaurant.menuItems.filter((i) => i.isGlutenFreeOption).length;

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      {/* Back link */}
      <Link
        href="/restaurants"
        className="mb-6 inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700"
      >
        <ArrowLeft size={14} />
        Back to restaurants
      </Link>

      {/* Restaurant header */}
      <div className="rounded-xl border border-gray-100 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{restaurant.name}</h1>
            <div className="mt-1 flex flex-wrap gap-2">
              {restaurant.categories.map(({ category }) => (
                <Link key={category.id} href={`/categories/${category.slug}`}>
                  <Badge variant="cuisine">
                    {category.iconEmoji} {category.name}
                  </Badge>
                </Link>
              ))}
            </div>
          </div>
          <GFBadge
            hasGlutenFree={restaurant.hasGlutenFree}
            hasGlutenFreeOption={restaurant.hasGlutenFreeOption}
            gfConfidence={restaurant.gfConfidence}
            gfSource={restaurant.gfSource}
          />
        </div>

        {/* Meta */}
        <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-gray-600">
          {restaurant.googleRating && (
            <span className="flex items-center gap-1.5">
              <Star size={14} className="fill-amber-400 text-amber-400" />
              {formatRating(restaurant.googleRating)}
              <span className="text-gray-400">({restaurant.googleReviewCount} reviews)</span>
            </span>
          )}
          {restaurant.priceLevel && (
            <span className="font-medium">{formatPriceLevel(restaurant.priceLevel)}</span>
          )}
          <span className="flex items-center gap-1.5">
            <MapPin size={14} />
            {restaurant.address}
          </span>
          {restaurant.phone && (
            <a
              href={`tel:${restaurant.phone}`}
              className="flex items-center gap-1.5 hover:text-green-700"
            >
              <Phone size={14} />
              {restaurant.phone}
            </a>
          )}
          {restaurant.websiteUrl && (
            <a
              href={restaurant.websiteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 text-green-600 hover:text-green-700"
            >
              <ExternalLink size={14} />
              Website
            </a>
          )}
        </div>

        {/* Where the GF information came from (chain guide, reviews, PDF/screenshot menus) */}
        {restaurant.allergenSummary && (restaurant.hasGlutenFree || restaurant.hasGlutenFreeOption) && (
          <p className="mt-4 rounded-lg border border-gray-100 bg-gray-50 px-4 py-3 text-sm text-gray-700">
            {restaurant.allergenSummary}
          </p>
        )}

        {/* GF summary counts */}
        {(gfItemCount > 0 || gfoItemCount > 0) && (
          <div className="mt-4 flex flex-wrap gap-3 rounded-lg bg-gray-50 px-4 py-3 text-sm">
            {gfItemCount > 0 && (
              <span className="text-green-700">
                <strong>{gfItemCount}</strong> gluten-free item{gfItemCount !== 1 ? "s" : ""} found
              </span>
            )}
            {gfoItemCount > 0 && (
              <span className="text-amber-700">
                <strong>{gfoItemCount}</strong> GF-modifiable item{gfoItemCount !== 1 ? "s" : ""} found
              </span>
            )}
          </div>
        )}
      </div>

      {/* Menu */}
      <div className="mt-6 rounded-xl border border-gray-100 bg-white p-6 shadow-sm">
        {/* Only GF/GFO dishes are stored, so this is not the full menu. */}
        <h2 className="mb-4 text-lg font-semibold text-gray-900">Gluten-free &amp; GF-option dishes</h2>
        <MenuDisplay
          items={restaurant.menuItems}
          hasGfData={restaurant.hasGlutenFree || restaurant.hasGlutenFreeOption}
          gfSource={restaurant.gfSource}
        />
      </div>

      {/* Data source disclosure */}
      <p className="mt-6 text-center text-xs text-gray-400">
        Gluten-free information comes from the restaurant&apos;s menu, the chain&apos;s allergen
        guide or customer reviews. Always confirm GF options directly with the restaurant before
        dining.
      </p>
    </div>
  );
}
