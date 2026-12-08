import type { Metadata } from "next";
import { prisma } from "@gluten-free/db";
import { CategoryGrid } from "@/components/categories/CategoryGrid";
import type { CategoryWithCount } from "@gluten-free/types";

type CategoryWithPrismaCount = {
  id: number;
  name: string;
  slug: string;
  iconEmoji: string | null;
  displayOrder: number;
  _count: { restaurants: number };
};

export const metadata: Metadata = { title: "Browse by Cuisine" };
export const revalidate = 3600;

export default async function CategoriesPage() {
  const categoriesRaw = await prisma.foodCategory.findMany({
    orderBy: { displayOrder: "asc" },
    include: { _count: { select: { restaurants: true } } },
  });

  const categories: CategoryWithCount[] = (categoriesRaw as CategoryWithPrismaCount[]).map((c) => ({
    ...c,
    restaurantCount: c._count.restaurants,
  }));

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <h1 className="mb-2 text-2xl font-bold text-gray-900">Browse by Cuisine</h1>
      <p className="mb-8 text-sm text-gray-500">
        Select a cuisine type to find restaurants near Mechanicsville, VA
      </p>
      <CategoryGrid categories={categories} />
    </div>
  );
}
