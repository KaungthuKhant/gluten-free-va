import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors",
  {
    variants: {
      variant: {
        default: "bg-gray-100 text-gray-700",
        gf: "bg-green-100 text-green-700 border border-green-200",
        gfo: "bg-amber-100 text-amber-700 border border-amber-200",
        reviews: "bg-sky-50 text-sky-700 border border-sky-200",
        cuisine: "bg-blue-50 text-blue-700 border border-blue-100",
        outline: "border border-gray-200 text-gray-600",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}
