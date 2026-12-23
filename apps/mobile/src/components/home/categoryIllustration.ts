import type { BrowseCategory } from "@/api/categories";

// These are illustrations for real catalog categories, never substitutes for product photos.
const art: Record<string, number> = {
  electronics: require("../../../assets/hargeisa/icons-electronics.webp"),
  fashion: require("../../../assets/hargeisa/icons-fashion.webp"),
  home: require("../../../assets/hargeisa/icons-home.webp"),
  beauty: require("../../../assets/hargeisa/icons-beauty.webp"),
  shoes: require("../../../assets/hargeisa/icons-shoes.webp"),
  baby: require("../../../assets/hargeisa/icons-baby.webp"),
  hardware: require("../../../assets/hargeisa/icons-hardware.webp"),
  auto: require("../../../assets/hargeisa/icons-auto.webp"),
  equipment: require("../../../assets/hargeisa/icons-equipment.webp"),
  building: require("../../../assets/hargeisa/icons-building.webp"),
  office: require("../../../assets/hargeisa/icons-office.webp"),
  packaging: require("../../../assets/hargeisa/icons-packaging.webp"),
  sport: require("../../../assets/hargeisa/icons-sport.webp"),
};

const aliases: Record<string, string> = {
  "home kitchen": "home", "home and kitchen": "home",
  "shoes bags": "shoes", "shoes and bags": "shoes",
  "baby toys": "baby", "baby and toys": "baby", kids: "baby",
  "tools hardware": "hardware", "tools and hardware": "hardware", tools: "hardware",
  automotive: "auto", machinery: "equipment", construction: "building",
  "business supplies": "office", "office supplies": "office", sports: "sport",
};

export function categoryIllustration(category: BrowseCategory): number | undefined {
  for (const key of category.keys) {
    const name = aliases[key] ?? key;
    if (Object.prototype.hasOwnProperty.call(art, name)) return art[name];
  }
  return undefined;
}
