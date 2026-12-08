import { Leaf, Wheat } from "lucide-react";
import { cn } from "@/lib/utils";
import type { MenuItem } from "@gluten-free/types";

interface MenuSectionProps {
  section: string;
  items: MenuItem[];
}

function MenuItemRow({ item }: { item: MenuItem }) {
  return (
    <div
      className={cn(
        "flex items-start justify-between gap-4 rounded-lg px-4 py-3 transition-colors",
        item.isGlutenFree && "bg-green-50/60",
        item.isGlutenFreeOption && !item.isGlutenFree && "bg-amber-50/60",
        !item.isGlutenFree && !item.isGlutenFreeOption && "hover:bg-gray-50",
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="font-medium text-gray-900">{item.name}</span>
          {item.isGlutenFree && (
            <span title="Gluten Free">
              <Leaf size={14} className="text-green-600 shrink-0" />
            </span>
          )}
          {item.isGlutenFreeOption && !item.isGlutenFree && (
            <span title="Gluten Free Option available">
              <Wheat size={14} className="text-amber-600 shrink-0" />
            </span>
          )}
        </div>
        {item.description && (
          <p className="mt-0.5 text-sm text-gray-500 line-clamp-2">{item.description}</p>
        )}
        {item.allergenNotes && (
          <p className="mt-0.5 text-xs text-gray-400 italic">{item.allergenNotes}</p>
        )}
      </div>
      {item.price && (
        <span className="shrink-0 text-sm font-medium text-gray-700">
          ${item.price.toFixed(2)}
        </span>
      )}
    </div>
  );
}

export function MenuSection({ section, items }: MenuSectionProps) {
  return (
    <div>
      <h3 className="mb-2 border-b border-gray-100 pb-2 text-sm font-semibold uppercase tracking-wider text-gray-500">
        {section}
      </h3>
      <div className="space-y-1">
        {items.map((item) => (
          <MenuItemRow key={item.id} item={item} />
        ))}
      </div>
    </div>
  );
}

interface MenuDisplayProps {
  items: MenuItem[];
  hasGfData: boolean;
  gfSource: string | null;
}

// Why a restaurant flagged GF/GFO has no dishes listed.
function emptyMessage(hasGfData: boolean, gfSource: string | null): string {
  if (!hasGfData) return "No gluten-free items found on this restaurant's menu.";
  if (gfSource === "reviews") {
    return "Gluten-free options come from customer reviews, which don't list specific dishes. Call ahead to ask what's available.";
  }
  return "This restaurant mentions gluten-free options, but its menu doesn't name specific dishes. Ask your server or check the restaurant's website.";
}

// Groups raw menu items by section and renders all sections
export function MenuDisplay({ items, hasGfData, gfSource }: MenuDisplayProps) {
  const sections = items.reduce<Record<string, MenuItem[]>>((acc, item) => {
    const key = item.section ?? "Menu Items";
    if (!acc[key]) acc[key] = [];
    acc[key]!.push(item);
    return acc;
  }, {});

  if (Object.keys(sections).length === 0) {
    return (
      <p className="text-sm text-gray-500 italic">{emptyMessage(hasGfData, gfSource)}</p>
    );
  }

  return (
    <div className="space-y-6">
      {/* Legend */}
      <div className="flex flex-wrap gap-4 text-xs text-gray-500">
        <span className="flex items-center gap-1.5">
          <Leaf size={13} className="text-green-600" /> Gluten Free
        </span>
        <span className="flex items-center gap-1.5">
          <Wheat size={13} className="text-amber-600" /> GF Option Available
        </span>
      </div>
      {Object.entries(sections).map(([section, sectionItems]) => (
        <MenuSection key={section} section={section} items={sectionItems} />
      ))}
    </div>
  );
}
