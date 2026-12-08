import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { prisma } from "@gluten-free/db";
import { RestaurantCard } from "@/components/restaurants/RestaurantCard";
import { GFFilter } from "@/components/filters/GFFilter";
import type { RestaurantListItem } from "@gluten-free/types";

export const revalidate = 3600;

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ gf?: string; gfo?: string }>;
}

// cache() deduplicates within a request — generateMetadata and the page share one DB call.
const getCategory = cache((slug: string) =>
  prisma.foodCategory.findUnique({ where: { slug } }),
);

async function getData(slug: string, gf: boolean, gfo: boolean) {
  const where = {
    categories: { some: { category: { slug } } },
    ...(gf && { hasGlutenFree: true }),
    ...(gfo && !gf && { OR: [{ hasGlutenFree: true }, { hasGlutenFreeOption: true }] }),
  };

  // Fetch category and restaurants in parallel
  const [category, restaurants] = await Promise.all([
    getCategory(slug),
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
      take: 60,
    }),
  ]);

  if (!category) return null;
  return { category, restaurants: restaurants as unknown as RestaurantListItem[] };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const category = await getCategory(slug);
  if (!category) return { title: "Not Found" };
  return { title: `${category.name} Restaurants` };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const sp = await searchParams;
  const gf = sp.gf === "true";
  const gfo = sp.gfo === "true";

  const data = await getData(slug, gf, gfo);
  if (!data) notFound();

  const { category, restaurants } = data;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-3xl" aria-hidden>
              {category.iconEmoji}
            </span>
            <h1 className="text-2xl font-bold text-gray-900">{category.name} Restaurants</h1>
          </div>
          <p className="mt-1 text-sm text-gray-500">
            {restaurants.length} restaurant{restaurants.length !== 1 ? "s" : ""} near
            Mechanicsville, VA
          </p>
        </div>
        <Suspense>
          <GFFilter className="w-auto" />
        </Suspense>
      </div>

      {restaurants.length === 0 ? (
        <div className="rounded-xl border border-gray-100 bg-white py-16 text-center">
          <p className="text-gray-500">No restaurants found for the selected filters.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {restaurants.map((r) => (
            <RestaurantCard key={r.id} restaurant={r} />
          ))}
        </div>
      )}
    </div>
  );
}
