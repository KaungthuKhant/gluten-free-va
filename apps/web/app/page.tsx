import Link from "next/link";
import { Leaf, Search } from "lucide-react";
import { prisma } from "@gluten-free/db";

export const revalidate = 3600;
import { CategoryGrid } from "@/components/categories/CategoryGrid";
import { RestaurantCard } from "@/components/restaurants/RestaurantCard";
import { Button } from "@/components/ui/button";
import type { CategoryWithCount, RestaurantListItem } from "@gluten-free/types";

type CategoryWithPrismaCount = {
  id: number;
  name: string;
  slug: string;
  iconEmoji: string | null;
  displayOrder: number;
  _count: { restaurants: number };
};

async function getHomeData() {
  const [categoriesRaw, featuredRaw] = await Promise.all([
    prisma.foodCategory.findMany({
      orderBy: { displayOrder: "asc" },
      include: { _count: { select: { restaurants: true } } },
    }),
    prisma.restaurant.findMany({
      where: { OR: [{ hasGlutenFree: true }, { hasGlutenFreeOption: true }] },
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
      take: 6,
    }),
  ]);

  const categories: CategoryWithCount[] = (categoriesRaw as CategoryWithPrismaCount[]).map((c) => ({
    ...c,
    restaurantCount: c._count.restaurants,
  }));

  return { categories, featured: featuredRaw as unknown as RestaurantListItem[] };
}

export default async function HomePage() {
  const { categories, featured } = await getHomeData();

  return (
    <div>
      {/* Hero */}
      <section className="bg-gradient-to-br from-green-700 to-green-900 py-16 text-white sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <div className="mb-4 flex justify-center">
              <Leaf size={48} className="text-green-300" />
            </div>
            <h1 className="text-3xl font-bold tracking-tight sm:text-5xl">
              Gluten-Free Dining Near Mechanicsville, VA
            </h1>
            <p className="mt-4 text-lg text-green-100">
              Discover restaurants within 20 miles that offer dedicated gluten-free menus
              or GF-modifiable options.
            </p>
            <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
              <Link href="/restaurants?gf=true">
                <Button size="lg" className="bg-white text-green-700 hover:bg-green-50">
                  Browse GF Restaurants
                </Button>
              </Link>
              <Link href="/restaurants">
                <Button
                  size="lg"
                  variant="outline"
                  className="border-white/30 bg-transparent text-white hover:bg-white/10"
                >
                  View All Restaurants
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Browse by Cuisine */}
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-xl font-bold text-gray-900">Browse by Cuisine</h2>
          <Link href="/categories" className="text-sm text-green-600 hover:text-green-700">
            View all →
          </Link>
        </div>
        <CategoryGrid categories={categories} />
      </section>

      {/* GF-Friendly Restaurants */}
      {featured.length > 0 && (
        <section className="border-t border-gray-100 bg-white">
          <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
            <div className="mb-6 flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold text-gray-900">
                  GF-Friendly Near Mechanicsville
                </h2>
                <p className="mt-1 text-sm text-gray-500">
                  Restaurants with confirmed gluten-free options
                </p>
              </div>
              <Link
                href="/restaurants?gfo=true"
                className="text-sm text-green-600 hover:text-green-700"
              >
                View all →
              </Link>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {featured.map((r) => (
                <RestaurantCard key={r.id} restaurant={r} />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Empty state when DB has no data yet */}
      {featured.length === 0 && (
        <section className="border-t border-gray-100 bg-white">
          <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 text-center">
            <Search size={40} className="mx-auto mb-4 text-gray-300" />
            <h2 className="text-lg font-semibold text-gray-700">No restaurant data yet</h2>
            <p className="mt-2 text-sm text-gray-500">
              Run the scraper to populate the database:{" "}
              <code className="rounded bg-gray-100 px-1.5 py-0.5 text-xs font-mono">
                pnpm scraper:run
              </code>
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
