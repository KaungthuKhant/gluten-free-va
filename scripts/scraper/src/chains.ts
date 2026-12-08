// National chains: their Google-listed "website" is a store-locator page with
// hours and an address, never a menu. GF information lives in one brand-wide
// allergen/nutrition guide, so the chains stage resolves each brand once and
// applies the result to every location (see chainStage.ts).
//
// Domains come from the restaurants' own websiteUrl values in the database.
// A restaurant matches when its website host equals a domain or is a subdomain
// of it (locations.chipotle.com → chipotle.com).

export interface ChainConfig {
  brand: string;
  domains: string[];
  // Brand homepage where the allergen/nutrition guide is discovered.
  homepage: string;
}

const chain = (brand: string, domains: string[], homepage = `https://www.${domains[0]}/`): ChainConfig => ({
  brand,
  domains,
  homepage,
});

export const CHAINS: ChainConfig[] = [
  chain("Applebee's", ["applebees.com"]),
  chain("Arby's", ["arbys.com"]),
  chain("Bojangles", ["bojangles.com"]),
  chain("Bonchon", ["bonchon.com"]),
  chain("Buffalo Wild Wings", ["buffalowildwings.com"]),
  chain("Burger King", ["burgerking.com"]),
  chain("CAVA", ["cava.com"]),
  chain("Charleys Cheesesteaks", ["charleys.com"]),
  chain("Chick-fil-A", ["chick-fil-a.com"]),
  chain("Chicken Salad Chick", ["chickensaladchick.com"]),
  chain("Chili's", ["chilis.com"]),
  chain("Chipotle", ["chipotle.com"]),
  chain("Chuy's", ["chuys.com"]),
  chain("Church's Texas Chicken", ["churchs.com"]),
  chain("Cicis Pizza", ["cicis.com"]),
  chain("Cook Out", ["cookout.com"]),
  chain("Cracker Barrel", ["crackerbarrel.com"]),
  chain("Crumbl", ["crumblcookies.com"]),
  chain("Dave & Buster's", ["daveandbusters.com"]),
  chain("Domino's", ["dominos.com"]),
  chain("Dunkin'", ["dunkindonuts.com", "dunkin.com"]),
  chain("First Watch", ["firstwatch.com"]),
  chain("Five Guys", ["fiveguys.com"]),
  chain("Golden Corral", ["goldencorral.com"]),
  chain("Hardee's", ["hardees.com"]),
  chain("Hooters", ["hooters.com"]),
  chain("IHOP", ["ihop.com"]),
  chain("Jason's Deli", ["jasonsdeli.com"]),
  chain("Jersey Mike's", ["jerseymikes.com"]),
  chain("Jimmy John's", ["jimmyjohns.com"]),
  chain("KFC", ["kfc.com"]),
  chain("Krispy Kreme", ["krispykreme.com"]),
  chain("Krispy Krunchy Chicken", ["krispykrunchy.com"]),
  chain("Little Caesars", ["littlecaesars.com"]),
  chain("LongHorn Steakhouse", ["longhornsteakhouse.com"]),
  chain("Maggiano's", ["maggianos.com"]),
  chain("Marco's Pizza", ["marcos.com"]),
  chain("McDonald's", ["mcdonalds.com"]),
  chain("Mellow Mushroom", ["mellowmushroom.com"]),
  chain("MOD Pizza", ["modpizza.com"]),
  chain("Noodles & Company", ["noodles.com"]),
  chain("Olive Garden", ["olivegarden.com"]),
  chain("Outback Steakhouse", ["outback.com"]),
  chain("Panda Express", ["pandaexpress.com"]),
  chain("Panera Bread", ["panerabread.com"]),
  chain("Papa Johns", ["papajohns.com"]),
  chain("Pizza Hut", ["pizzahut.com"]),
  chain("Popeyes", ["popeyes.com"]),
  chain("Raising Cane's", ["raisingcanes.com"]),
  chain("Red Lobster", ["redlobster.com"]),
  chain("Red Robin", ["redrobin.com"]),
  chain("Sonic", ["sonicdrivein.com"]),
  chain("Starbucks", ["starbucks.com", "starbucks.ca"], "https://www.starbucks.com/"),
  chain("Subway", ["subway.com"]),
  chain("Taco Bell", ["tacobell.com"]),
  chain("Texas Roadhouse", ["texasroadhouse.com"]),
  chain("The Cheesecake Factory", ["thecheesecakefactory.com"]),
  chain("Topgolf", ["topgolf.com"]),
  chain("Waffle House", ["wafflehouse.com"]),
  chain("Wawa", ["wawa.com"]),
  chain("Wendy's", ["wendys.com"]),
  chain("Wingstop", ["wingstop.com"]),
  chain("Zaxby's", ["zaxbys.com"]),
];

export function findChain(websiteUrl: string | null | undefined): ChainConfig | null {
  if (!websiteUrl) return null;
  let host: string;
  try {
    host = new URL(websiteUrl).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return null;
  }
  return (
    CHAINS.find((c) => c.domains.some((d) => host === d || host.endsWith(`.${d}`))) ?? null
  );
}
