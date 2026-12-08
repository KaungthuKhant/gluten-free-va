import type { Metadata } from "next";
import { Suspense } from "react";
import { prisma } from "@gluten-free/db";
import { RestaurantCard } from "@/components/restaurants/RestaurantCard";
import { SearchInput } from "@/components/filters/SearchInput";
import { GFFilter } from "@/components/filters/GFFilter";
import type { RestaurantListItem } from "@gluten-free/types";

export const metadata: Metadata = { title: "Search Restaurants" };

interface SearchParams {
  q?: string;
  gf?: string;
  gfo?: string;
  category?: string;
}

async function search(params: SearchParams): Promise<RestaurantListItem[]> {
  const { q, gf, gfo, category } = params;
  if (!q) return [];

  const results = await prisma.restaurant.findMany({
    where: {
      name: { contains: q, mode: "insensitive" },
      ...(gf === "true" && { hasGlutenFree: true }),
      ...(gfo === "true" &&
        gf !== "true" && {
          OR: [{ hasGlutenFree: true }, { hasGlutenFreeOption: true }],
        }),
      ...(category && { categories: { some: { category: { slug: category } } } }),
    },
    include: {
      categories: { include: { category: true }, orderBy: { isPrimary: "desc" } },
    },
    orderBy: [{ hasGlutenFree: "desc" }, { googleRating: "desc" }],
    take: 50,
  });

  return results as unknown as RestaurantListItem[];
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const results = await search(params);
  const query = params.q ?? "";

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <h1 className="mb-6 text-2xl font-bold text-gray-900">Search</h1>

      <div className="mb-6 flex flex-wrap gap-3">
        <Suspense>
          <SearchInput placeholder="Type a restaurant name or cuisine..." className="max-w-md flex-1" />
          <GFFilter />
        </Suspense>
      </div>

      {query && (
        <p className="mb-4 text-sm text-gray-500">
          {results.length} result{results.length !== 1 ? "s" : ""} for &ldquo;{query}&rdquo;
        </p>
      )}

      {results.length === 0 && query ? (
        <div className="rounded-xl border border-gray-100 bg-white py-16 text-center">
          <p className="text-gray-500">No restaurants found for &ldquo;{query}&rdquo;.</p>
        </div>
      ) : results.length === 0 ? (
        <div className="rounded-xl border border-gray-100 bg-white py-16 text-center">
          <p className="text-gray-400">Start typing to search restaurants</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {results.map((r) => (
            <RestaurantCard key={r.id} restaurant={r} />
          ))}
        </div>
      )}
    </div>
  );
}
