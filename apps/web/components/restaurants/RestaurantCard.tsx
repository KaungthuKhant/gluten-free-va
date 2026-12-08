import Link from "next/link";
import { MapPin, Star, DollarSign, Phone } from "lucide-react";
import { GFBadge } from "./GFBadge";
import { Badge } from "@/components/ui/badge";
import { formatPriceLevel, formatRating, cn } from "@/lib/utils";
import type { RestaurantListItem } from "@gluten-free/types";

interface RestaurantCardProps {
  restaurant: RestaurantListItem;
  className?: string;
}

export function RestaurantCard({ restaurant, className }: RestaurantCardProps) {
  const primaryCategory = restaurant.categories.find((c) => c.isPrimary)?.category;
  const allCategories = restaurant.categories.map((c) => c.category);

  return (
    <Link
      href={`/restaurants/${restaurant.slug}`}
      className={cn(
        "group flex flex-col gap-3 rounded-xl border border-gray-100 bg-white p-5 shadow-sm",
        "hover:shadow-md hover:border-gray-200 transition-all duration-200",
        className,
      )}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate font-semibold text-gray-900 group-hover:text-green-700 transition-colors">
            {restaurant.name}
          </h3>
          {primaryCategory && (
            <p className="mt-0.5 text-sm text-gray-500">{primaryCategory.name}</p>
          )}
        </div>
        {restaurant.priceLevel && (
          <span className="shrink-0 text-sm font-medium text-gray-500">
            {formatPriceLevel(restaurant.priceLevel)}
          </span>
        )}
      </div>

      {/* GF Badges */}
      <GFBadge
        hasGlutenFree={restaurant.hasGlutenFree}
        hasGlutenFreeOption={restaurant.hasGlutenFreeOption}
        gfConfidence={restaurant.gfConfidence}
        gfSource={restaurant.gfSource}
        size="sm"
      />

      {/* GF item preview pills */}
      {restaurant.menuItems && restaurant.menuItems.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {restaurant.menuItems.map((item, idx) => (
            <span
              key={`${item.name}-${idx}`}
              className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                item.isGlutenFree
                  ? "bg-green-50 text-green-700"
                  : "bg-amber-50 text-amber-700"
              }`}
            >
              {item.name}
            </span>
          ))}
        </div>
      )}

      {/* Cuisine tags */}
      {allCategories.length > 1 && (
        <div className="flex flex-wrap gap-1">
          {allCategories.slice(0, 3).map((cat) => (
            <Badge key={cat.id} variant="cuisine" className="text-[11px]">
              {cat.iconEmoji} {cat.name}
            </Badge>
          ))}
        </div>
      )}

      {/* Meta row */}
      <div className="flex items-center gap-3 text-sm text-gray-500">
        {restaurant.googleRating && (
          <span className="flex items-center gap-1">
            <Star size={13} className="fill-amber-400 text-amber-400" />
            {formatRating(restaurant.googleRating)}
            <span className="text-gray-400">({restaurant.googleReviewCount})</span>
          </span>
        )}
        {restaurant.city && (
          <span className="flex items-center gap-1 truncate">
            <MapPin size={13} />
            {restaurant.city}
          </span>
        )}
      </div>
    </Link>
  );
}
