import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@gluten-free/db";
import type { ApiResponse, RestaurantListItem } from "@gluten-free/types";

const querySchema = z.object({
  q: z.string().min(1, "Search query is required"),
  gf: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  gfo: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  category: z.string().optional(),
});

export async function GET(request: NextRequest) {
  const params = Object.fromEntries(request.nextUrl.searchParams.entries());
  const parsed = querySchema.safeParse(params);

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { q, gf, gfo, category } = parsed.data;

  const restaurants = await prisma.restaurant.findMany({
    where: {
      name: { contains: q, mode: "insensitive" },
      ...(gf && { hasGlutenFree: true }),
      ...(gfo && !gf && {
        OR: [{ hasGlutenFree: true }, { hasGlutenFreeOption: true }],
      }),
      ...(category && {
        categories: { some: { category: { slug: category } } },
      }),
    },
    include: {
      categories: {
        include: { category: true },
        orderBy: { isPrimary: "desc" },
      },
    },
    orderBy: [{ hasGlutenFree: "desc" }, { googleRating: "desc" }],
    take: 50,
  });

  return NextResponse.json<ApiResponse<RestaurantListItem[]>>({
    data: restaurants as unknown as RestaurantListItem[],
  });
}
