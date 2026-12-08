import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@gluten-free/db";
import type { ApiResponse, PaginationMeta, RestaurantListItem } from "@gluten-free/types";

const querySchema = z.object({
  category: z.string().optional(),
  gf: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  gfo: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  q: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

const categoryInclude = {
  categories: {
    include: { category: true },
    orderBy: { isPrimary: "desc" as const },
  },
  menuItems: {
    where: { OR: [{ isGlutenFree: true }, { isGlutenFreeOption: true }] },
    orderBy: { isGlutenFree: "desc" as const },
    take: 3,
    select: { name: true, isGlutenFree: true, isGlutenFreeOption: true },
  },
  _count: { select: { menuItems: true } },
};

export async function GET(request: NextRequest) {
  const params = Object.fromEntries(request.nextUrl.searchParams.entries());
  const parsed = querySchema.safeParse(params);

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { category, gf, gfo, q, page, pageSize } = parsed.data;

  const where = {
    ...(gf && { hasGlutenFree: true }),
    ...(gfo && !gf && {
      OR: [{ hasGlutenFree: true }, { hasGlutenFreeOption: true }],
    }),
    ...(category && {
      categories: { some: { category: { slug: category } } },
    }),
    ...(q && {
      name: { contains: q, mode: "insensitive" as const },
    }),
  };

  const [total, restaurants] = await Promise.all([
    prisma.restaurant.count({ where }),
    prisma.restaurant.findMany({
      where,
      include: categoryInclude,
      orderBy: [{ hasGlutenFree: "desc" }, { googleRating: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const meta: PaginationMeta = {
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize),
  };

  const response = NextResponse.json<ApiResponse<RestaurantListItem[]>>({
    data: restaurants as unknown as RestaurantListItem[],
    meta,
  });
  response.headers.set("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
  return response;
}
