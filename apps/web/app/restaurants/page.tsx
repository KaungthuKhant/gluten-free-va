import type { Metadata } from "next";
import { Suspense } from "react";
import { unstable_cache } from "next/cache";
import { prisma } from "@gluten-free/db";
import { RestaurantCard } from "@/components/restaurants/RestaurantCard";
import { GFFilter } from "@/components/filters/GFFilter";
import { SearchInput } from "@/components/filters/SearchInput";
import { CuisineFilter } from "@/components/filters/CuisineFilter";
import type { RestaurantListItem } from "@gluten-free/types";

export const metadata: Metadata = { title: "All Restaurants" };

interface SearchParams {
  category?: string;
  gf?: string;
  gfo?: string;
  q?: string;
  page?: string;
}

// Categories never change between requests — cache for 1 hour across all visitors.
const getCategories = unstable_cache(
  () => prisma.foodCategory.findMany({ orderBy: { displayOrder: "asc" } }),
  ["sidebar-categories"],
  { revalidate: 3600 },
);

async function getRestaurants(searchParams: SearchParams) {
  const gf = searchParams.gf === "true";
  const gfo = searchParams.gfo === "true";
  const page = Math.max(1, Number(searchParams.page ?? 1));
  const pageSize = 20;

  const where = {
    ...(gf && { hasGlutenFree: true }),
    ...(gfo && !gf && { OR: [{ hasGlutenFree: true }, { hasGlutenFreeOption: true }] }),
    ...(searchParams.category && {
      categories: { some: { category: { slug: searchParams.category } } },
    }),
    ...(searchParams.q && { name: { contains: searchParams.q, mode: "insensitive" as const } }),
  };

  const [total, restaurants, categories] = await Promise.all([
    prisma.restaurant.count({ where }),
    prisma.restaurant.findMany({
      where,
      include: {
        categories: { include: { category: true }, orderBy: { isPrimary: "desc" } },
        menuItems: {
          where: { OR: [{ isGlutenFree: true }, { isGlutenFreeOption: true }] },
          orderBy: { isGlutenFree: "desc" },
          take: 3,
          select: { name: true, isGlutenFree: true, isGlutenFreeOption: true },
        },
      },
      orderBy: [{ hasGlutenFree: "desc" }, { googleRating: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    getCategories(),
  ]);

  return {
    restaurants: restaurants as unknown as RestaurantListItem[],
    total,
    totalPages: Math.ceil(total / pageSize),
    page,
    categories,
  };
}

export default async function RestaurantsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const { restaurants, total, categories } = await getRestaurants(params);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Restaurants</h1>
        <p className="mt-1 text-sm text-gray-500">{total} results near Mechanicsville, VA</p>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row">
        {/* Sidebar filters */}
        <aside className="w-full shrink-0 space-y-6 lg:w-56">
          <Suspense>
            <SearchInput placeholder="Search by name..." />
            <GFFilter />
            <CuisineFilter categories={categories} />
          </Suspense>
        </aside>

        {/* Results grid */}
        <div className="flex-1">
          {restaurants.length === 0 ? (
            <div className="rounded-xl border border-gray-100 bg-white py-16 text-center">
              <p className="text-gray-500">No restaurants match your filters.</p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {restaurants.map((r) => (
                <RestaurantCard key={r.id} restaurant={r} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
