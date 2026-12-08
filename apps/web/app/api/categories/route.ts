import { NextResponse } from "next/server";
import { prisma } from "@gluten-free/db";
import type { ApiResponse, CategoryWithCount } from "@gluten-free/types";

type CategoryWithPrismaCount = {
  id: number;
  name: string;
  slug: string;
  iconEmoji: string | null;
  displayOrder: number;
  _count: { restaurants: number };
};

export async function GET() {
  const categories = await prisma.foodCategory.findMany({
    orderBy: { displayOrder: "asc" },
    include: {
      _count: { select: { restaurants: true } },
    },
  });

  const data: CategoryWithCount[] = (categories as CategoryWithPrismaCount[]).map((cat) => ({
    id: cat.id,
    name: cat.name,
    slug: cat.slug,
    iconEmoji: cat.iconEmoji,
    displayOrder: cat.displayOrder,
    restaurantCount: cat._count.restaurants,
  }));

  const response = NextResponse.json<ApiResponse<CategoryWithCount[]>>({ data });
  response.headers.set("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
  return response;
}
