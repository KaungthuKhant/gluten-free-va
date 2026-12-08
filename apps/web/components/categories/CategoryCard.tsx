import Link from "next/link";
import { cn } from "@/lib/utils";
import type { CategoryWithCount } from "@gluten-free/types";

interface CategoryCardProps {
  category: CategoryWithCount;
  className?: string;
}

export function CategoryCard({ category, className }: CategoryCardProps) {
  return (
    <Link
      href={`/categories/${category.slug}`}
      className={cn(
        "group flex flex-col items-center gap-2 rounded-xl border border-gray-100 bg-white p-5 text-center shadow-sm",
        "hover:shadow-md hover:border-green-200 hover:bg-green-50/30 transition-all duration-200",
        className,
      )}
    >
      <span className="text-3xl" aria-hidden>
        {category.iconEmoji ?? "🍽️"}
      </span>
      <span className="font-medium text-gray-800 group-hover:text-green-700 transition-colors">
        {category.name}
      </span>
      <span className="text-xs text-gray-400">
        {category.restaurantCount} restaurant{category.restaurantCount !== 1 ? "s" : ""}
      </span>
    </Link>
  );
}
