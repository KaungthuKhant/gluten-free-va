"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

type GFFilterValue = "all" | "gf" | "gfo";

interface GFFilterProps {
  className?: string;
}

const OPTIONS: Array<{ value: GFFilterValue; label: string; title: string }> = [
  { value: "all", label: "All", title: "Show all restaurants" },
  { value: "gf", label: "Gluten Free", title: "Only restaurants with dedicated GF items" },
  { value: "gfo", label: "GF Options", title: "Restaurants with GF or GF-modifiable items" },
];

export function GFFilter({ className }: GFFilterProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const current: GFFilterValue =
    searchParams.get("gf") === "true"
      ? "gf"
      : searchParams.get("gfo") === "true"
        ? "gfo"
        : "all";

  function handleChange(value: GFFilterValue) {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("gf");
    params.delete("gfo");
    params.delete("page");

    if (value === "gf") params.set("gf", "true");
    if (value === "gfo") params.set("gfo", "true");

    router.push(`${pathname}?${params.toString()}`);
  }

  return (
    <div className={cn("flex rounded-lg border border-gray-200 bg-gray-50 p-1 gap-1", className)}>
      {OPTIONS.map((opt) => (
        <button
          key={opt.value}
          title={opt.title}
          onClick={() => handleChange(opt.value)}
          className={cn(
            "flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-all",
            current === opt.value
              ? "bg-white text-gray-900 shadow-sm"
              : "text-gray-500 hover:text-gray-700",
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
