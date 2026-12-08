"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import type { FoodCategory } from "@gluten-free/types";

interface CuisineFilterProps {
  categories: FoodCategory[];
  className?: string;
}

export function CuisineFilter({ categories, className }: CuisineFilterProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const selected = searchParams.get("category") ?? "";

  function handleSelect(slug: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("page");
    if (selected === slug) {
      params.delete("category");
    } else {
      params.set("category", slug);
    }
    router.push(`${pathname}?${params.toString()}`);
  }

  return (
    <div className={cn("space-y-1", className)}>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-500">
        Cuisine
      </p>
      {categories.map((cat) => (
        <button
          key={cat.id}
          onClick={() => handleSelect(cat.slug)}
          className={cn(
            "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors text-left",
            selected === cat.slug
              ? "bg-green-50 text-green-700 font-medium"
              : "text-gray-600 hover:bg-gray-50 hover:text-gray-900",
          )}
        >
          <span>{cat.iconEmoji}</span>
          <span>{cat.name}</span>
        </button>
      ))}
    </div>
  );
}
