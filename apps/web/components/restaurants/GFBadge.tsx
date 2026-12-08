import { Leaf, MessageSquare, Wheat } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@radix-ui/react-tooltip";
import { Badge } from "@/components/ui/badge";

interface GFBadgeProps {
  hasGlutenFree: boolean;
  hasGlutenFreeOption: boolean;
  gfConfidence?: number;
  gfSource?: string | null;
  size?: "sm" | "md";
}

const SOURCE_LABELS: Record<string, string> = {
  menu_scrape: "Found on restaurant menu",
  api_attribute: "Reported via Yelp",
  chain_guide: "From the chain's official allergen guide",
  allergen_chart: "No gluten or wheat marked in the chain's allergen chart",
  reviews: "Mentioned in customer reviews — not confirmed on the menu",
};

export function GFBadge({
  hasGlutenFree,
  hasGlutenFreeOption,
  gfConfidence,
  gfSource,
  size = "md",
}: GFBadgeProps) {
  const iconSize = size === "sm" ? 10 : 12;
  const sourceLabel = gfSource ? SOURCE_LABELS[gfSource] ?? gfSource : null;
  const confidencePct = gfConfidence ? Math.round(gfConfidence * 100) : null;

  if (!hasGlutenFree && !hasGlutenFreeOption) return null;

  // Review mentions are a weaker signal than a menu: show one neutral badge
  // instead of the green/amber ones so it is never mistaken for a confirmed menu.
  if (gfSource === "reviews") {
    return (
      <TooltipProvider delayDuration={200}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge variant="reviews" className="cursor-default">
              <MessageSquare size={iconSize} />
              GF in reviews
            </Badge>
          </TooltipTrigger>
          <TooltipContent className="max-w-[220px] rounded-md bg-gray-900 px-3 py-1.5 text-xs text-white shadow">
            <p>{SOURCE_LABELS["reviews"]}</p>
            <p className="text-gray-300">Call ahead to confirm.</p>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex flex-wrap gap-1">
        {hasGlutenFree && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge variant="gf" className="cursor-default">
                <Leaf size={iconSize} />
                Gluten Free
              </Badge>
            </TooltipTrigger>
            <TooltipContent className="max-w-[200px] rounded-md bg-gray-900 px-3 py-1.5 text-xs text-white shadow">
              {sourceLabel && <p>{sourceLabel}</p>}
              {/* The chain doesn't call these items gluten-free — flag cross-contact. */}
              {gfSource === "allergen_chart" && (
                <p className="text-gray-300">Not labelled GF by the chain; ask about cross-contact.</p>
              )}
              {confidencePct && <p className="text-gray-300">{confidencePct}% confidence</p>}
            </TooltipContent>
          </Tooltip>
        )}
        {hasGlutenFreeOption && !hasGlutenFree && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge variant="gfo" className="cursor-default">
                <Wheat size={iconSize} />
                GF Options
              </Badge>
            </TooltipTrigger>
            <TooltipContent className="max-w-[200px] rounded-md bg-gray-900 px-3 py-1.5 text-xs text-white shadow">
              <p>Items can be modified to be gluten-free</p>
              {sourceLabel && <p className="text-gray-300">{sourceLabel}</p>}
            </TooltipContent>
          </Tooltip>
        )}
      </div>
    </TooltipProvider>
  );
}
