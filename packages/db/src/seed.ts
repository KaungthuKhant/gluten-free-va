import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const FOOD_CATEGORIES = [
  { name: "American", slug: "american", iconEmoji: "🍔", displayOrder: 1 },
  { name: "Italian", slug: "italian", iconEmoji: "🍝", displayOrder: 2 },
  { name: "Mexican", slug: "mexican", iconEmoji: "🌮", displayOrder: 3 },
  { name: "Chinese", slug: "chinese", iconEmoji: "🥡", displayOrder: 4 },
  { name: "Japanese", slug: "japanese", iconEmoji: "🍱", displayOrder: 5 },
  { name: "Thai", slug: "thai", iconEmoji: "🍜", displayOrder: 6 },
  { name: "Indian", slug: "indian", iconEmoji: "🍛", displayOrder: 7 },
  { name: "Mediterranean", slug: "mediterranean", iconEmoji: "🫒", displayOrder: 8 },
  { name: "BBQ", slug: "bbq", iconEmoji: "🔥", displayOrder: 9 },
  { name: "Seafood", slug: "seafood", iconEmoji: "🦞", displayOrder: 10 },
  { name: "Burgers", slug: "burgers", iconEmoji: "🍔", displayOrder: 11 },
  { name: "Pizza", slug: "pizza", iconEmoji: "🍕", displayOrder: 12 },
  { name: "Sandwiches", slug: "sandwiches", iconEmoji: "🥪", displayOrder: 13 },
  { name: "Breakfast & Brunch", slug: "breakfast-brunch", iconEmoji: "🥞", displayOrder: 14 },
  { name: "Desserts & Bakery", slug: "desserts-bakery", iconEmoji: "🎂", displayOrder: 15 },
  { name: "Cafe & Coffee", slug: "cafe-coffee", iconEmoji: "☕", displayOrder: 16 },
  { name: "Bar & Pub", slug: "bar-pub", iconEmoji: "🍺", displayOrder: 17 },
  { name: "Korean", slug: "korean", iconEmoji: "🥘", displayOrder: 18 },
  { name: "Vietnamese", slug: "vietnamese", iconEmoji: "🍲", displayOrder: 19 },
  { name: "Latin American", slug: "latin-american", iconEmoji: "🫔", displayOrder: 20 },
  { name: "Middle Eastern", slug: "middle-eastern", iconEmoji: "🧆", displayOrder: 21 },
  { name: "Greek", slug: "greek", iconEmoji: "🥙", displayOrder: 22 },
] as const;

async function main() {
  console.log("Seeding food categories...");

  for (const category of FOOD_CATEGORIES) {
    await prisma.foodCategory.upsert({
      where: { slug: category.slug },
      update: { name: category.name, iconEmoji: category.iconEmoji, displayOrder: category.displayOrder },
      create: category,
    });
  }

  const count = await prisma.foodCategory.count();
  console.log(`✓ Seeded ${count} food categories`);
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
