import Link from "next/link";
import { Leaf } from "lucide-react";

export function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-gray-100 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-bold text-green-700">
          <Leaf size={20} className="text-green-600" />
          GlutenFree VA
        </Link>
        <nav className="hidden items-center gap-6 text-sm font-medium text-gray-600 sm:flex">
          <Link href="/restaurants" className="hover:text-green-700 transition-colors">
            Restaurants
          </Link>
          <Link href="/categories" className="hover:text-green-700 transition-colors">
            Cuisines
          </Link>
        </nav>
      </div>
    </header>
  );
}
