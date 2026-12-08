import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@gluten-free/db";
import type { ApiResponse, RestaurantDetail } from "@gluten-free/types";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;

  const restaurant = await prisma.restaurant.findUnique({
    where: { slug },
    include: {
      menuItems: {
        orderBy: [{ section: "asc" }, { name: "asc" }],
      },
      categories: {
        include: { category: true },
        orderBy: { isPrimary: "desc" },
      },
    },
  });

  if (!restaurant) {
    return NextResponse.json({ error: "Restaurant not found" }, { status: 404 });
  }

  const response = NextResponse.json<ApiResponse<RestaurantDetail>>({
    data: restaurant as unknown as RestaurantDetail,
  });
  response.headers.set("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
  return response;
}
