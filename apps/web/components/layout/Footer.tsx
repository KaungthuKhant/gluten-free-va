import Link from "next/link";
import { Leaf } from "lucide-react";

export function Footer() {
  return (
    <footer className="mt-auto border-t border-gray-100 bg-gray-50 py-8">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:justify-between sm:text-left">
          <div className="flex items-center gap-2 text-sm font-semibold text-green-700">
            <Leaf size={16} />
            GlutenFree VA
          </div>
          <p className="text-xs text-gray-400">
            Restaurant data scraped from public menus. Always confirm with the restaurant directly.
          </p>
          <nav className="flex gap-4 text-xs text-gray-500">
            <Link href="/restaurants" className="hover:text-gray-700">
              Restaurants
            </Link>
            <Link href="/categories" className="hover:text-gray-700">
              Cuisines
            </Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
