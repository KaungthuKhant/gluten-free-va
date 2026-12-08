import * as cheerio from "cheerio";
import type { ClassifierResult } from "@gluten-free/types";

// ─── GF Detection Patterns ─────────────────────────────────────────────────────

const GF_REGEXES = [
  /\bgluten[- ]free\b/i,
  /\bceliac[- ](?:safe|friendly)\b/i,
  /\bno[- ]gluten\b/i,
  /\bwheat[- ]free\b/i,
  /\bcontains no wheat\b/i,
];

// Matches (GF), [GF], (GF/V), (GF):, (Gluten-Free), etc. — allows trailing content before closing bracket
const GF_INLINE_TAG = /[\[(]\s*(?:gf|gluten[- ]free)[^)\]]*[\])]/i;

// Section headings that signal a dedicated GF section
const GF_SECTION_HEADINGS = [
  /gluten[- ]free\s+(?:menu|options?|items?|section)/i,
  /gf\s+(?:menu|options?|items?|section)/i,
  /allergen\s+information/i,
  /dietary\s+(?:restrictions?|options?)/i,
];

// ─── GFO Detection Patterns ────────────────────────────────────────────────────

const GFO_REGEXES = [
  /\bcan be made\s+(?:gluten[- ]free|gf)\b/i,
  /\bavailable\s+(?:gluten[- ]free|gf)\b/i,
  /\bgluten[- ]free\s+(?:option|available|upon request)\b/i,
  /\bsubstitute\s+(?:with\s+)?(?:gf|gluten[- ]free)\b/i,
  /\bgf\s+(?:bun|crust|pasta|bread|wrap)\s+available\b/i,
  /\bupon\s+request[:\s]+(?:gf|gluten[- ]free)\b/i,
  /\bask\s+(?:about\s+)?(?:gf|gluten[- ]free)\s+(?:preparation|option)\b/i,
];

const GFO_INLINE_TAG = /[\[(]\s*gfo\b/i;

// ─── Text Extraction Helpers ───────────────────────────────────────────────────

// Elements that never hold menu items. Consent managers (OneTrust, Cookiebot,
// Termly...) render headings like "Strictly Necessary Cookies" that Tier 5
// would otherwise read as GF items.
const NOISE_SELECTOR = [
  "script",
  "style",
  "nav",
  "footer",
  "header",
  "[aria-hidden='true']",
  "[id*='onetrust' i]",
  "[class*='onetrust' i]",
  // Banner/notice containers only — a bakery's "cookies" section must survive.
  "[id*='cookie-banner' i]",
  "[class*='cookie-banner' i]",
  "[id*='cookie-notice' i]",
  "[class*='cookie-notice' i]",
  "[id*='cookie-law' i]",
  "[class*='cookie-consent' i]",
  "[id*='consent' i]",
  "[class*='consent' i]",
  "[id*='gdpr' i]",
  "[class*='gdpr' i]",
  "[id*='ccpa' i]",
  "[id*='CybotCookiebot' i]",
].join(", ");

interface TextBlock {
  text: string;
  section: string | null;
  isHeading: boolean;
  headingLevel?: number; // 1–6 for h1–h6, undefined for non-headings
}

function extractTextBlocks(html: string): TextBlock[] {
  const $ = cheerio.load(html);
  const blocks: TextBlock[] = [];
  let currentSection: string | null = null;

  // Remove script, style, nav, footer and cookie/consent-banner noise
  $(NOISE_SELECTOR).remove();

  $("body *").each((_i, el) => {
    const tag = (el as { tagName?: string }).tagName ?? "";
    const text = $(el).clone().children().remove().end().text().trim();

    if (!text || text.length < 2) return;

    const isHeading = /^h[1-6]$/.test(tag);

    if (isHeading) {
      currentSection = text;
      const headingNum = parseInt(tag[1] ?? "0");
      blocks.push({ text, section: currentSection, isHeading: true, headingLevel: headingNum });
    } else if (["p", "li", "td", "span", "div"].includes(tag)) {
      blocks.push({ text, section: currentSection, isHeading: false });
    }
  });

  return blocks;
}

// ─── Main Classifier ───────────────────────────────────────────────────────────

// Bare GF keyword — not a menu item name, just a label or UI element
const GF_KEYWORD_ONLY = /^(?:gluten[- ]?free|gf|gfo|gfv)$/i;

// Maximum length for a menu item name — anything longer is a description, legend, or FAQ
const MAX_ITEM_NAME_LEN = 100;

// Menu legends ("V = vegan | GF = gluten free") explain markers; they are not items.
const LEGEND_PAIR = /\b[A-Za-z]{1,4}\s*[=:]\s*[A-Za-z]/g;
const GF_LEGEND = /\bgf\s*[=:–-]\s*gluten/i;

// Consent / legal boilerplate that slips past NOISE_SELECTOR.
// Cookie *categories* and policy wording only; "Chocolate Chip Cookies (GF)" is a real item.
const BOILERPLATE =
  /\b(?:strictly necessary|functional|performance|targeting|analytics|marketing|advertising) cookies\b|\bcookie (?:policy|settings|preferences)\b|personal (?:data|information)|privacy policy|\bconsent\b|terms of (?:use|service)|do not sell/i;

function isValidItemName(name: string): boolean {
  if (name.length < 2 || name.length > MAX_ITEM_NAME_LEN || GF_KEYWORD_ONLY.test(name)) return false;
  if (GF_LEGEND.test(name) || (name.match(LEGEND_PAIR)?.length ?? 0) >= 2) return false;
  return !BOILERPLATE.test(name);
}

export function classifyHtml(
  html: string,
  opts?: {
    // True when the scraper has navigated to a dedicated GF sub-page
    // (e.g. /menus/richmond/gluten-free/). All items on the page are GF
    // so Tier 5 extracts every h4/h5 heading as a GF menu item.
    pageIsGlutenFreeMenu?: boolean;
  },
): ClassifierResult {
  const blocks = extractTextBlocks(html);
  const fullText = blocks.map((b) => b.text).join(" ");

  let hasGlutenFree = false;
  let hasGlutenFreeOption = false;
  let confidence = 0;

  const items: ClassifierResult["items"] = [];

  // Tier 1 — whole-page GF regex scan (confidence: 0.95)
  for (const regex of GF_REGEXES) {
    if (regex.test(fullText)) {
      hasGlutenFree = true;
      confidence = Math.max(confidence, 0.95);
      break;
    }
  }

  // Tier 2 — dedicated GF section heading (confidence: 0.85)
  const hasGfSection = blocks.some(
    (b) => b.isHeading && GF_SECTION_HEADINGS.some((p) => p.test(b.text)),
  );
  if (hasGfSection) {
    hasGlutenFree = true;
    confidence = Math.max(confidence, 0.85);
  }

  // GFO — whole-page modifier phrase scan
  for (const regex of GFO_REGEXES) {
    if (regex.test(fullText)) {
      hasGlutenFreeOption = true;
      break;
    }
  }

  // Tier 3 — item-level inline tags: extract individual GF/GFO menu items
  // h1/h2 are section dividers; h3-h6 are often item names (e.g. Food Menu Pro plugin)
  for (const block of blocks) {
    if (block.isHeading && !GF_INLINE_TAG.test(block.text)) continue;

    const isGF =
      GF_INLINE_TAG.test(block.text) ||
      GF_REGEXES.some((r) => r.test(block.text));
    const isGFO =
      GFO_INLINE_TAG.test(block.text) ||
      GFO_REGEXES.some((r) => r.test(block.text));

    if (isGF || isGFO) {
      // Strip inline tag annotations to get a clean item name
      const name = block.text
        .replace(/[\[(]\s*(?:gf|gfo|gluten[- ]free(?:\s+option)?)[^)\]]*[\])]/gi, "")
        .replace(/\s+/g, " ")
        .trim();

      if (isValidItemName(name)) {
        items.push({
          name,
          section: block.section,
          isGlutenFree: isGF,
          isGlutenFreeOption: isGFO && !isGF,
          rawText: block.text,
        });
      }

      if (isGF) {
        hasGlutenFree = true;
        confidence = Math.max(confidence, 0.8);
      }
      if (isGFO) {
        hasGlutenFreeOption = true;
      }
    }
  }

  // Tier 4 — CSS class-based GF markers. Two sub-patterns handled:
  //
  // (A) SECTION-LEVEL: a container div has "gluten-free" in its class
  //     (e.g. class="food-section--sub steaks-gluten-free"). All items inside
  //     are GF. Walk DOWN to find item names within the section.
  //
  // (B) ITEM-LEVEL: a small sibling span/div has class="gluten-free" next to
  //     the price (e.g. ymc-smart-filter, BentoBox). Walk UP to the nearest
  //     ancestor that holds the item title.
  {
    const $ = cheerio.load(html);
    $(NOISE_SELECTOR).remove();
    const seenNames = new Set(items.map((i) => i.name.toLowerCase()));

    $("[class]").each((_i, el) => {
      const cls = ($(el).attr("class") ?? "").toLowerCase();
      if (!/\bgluten[_-]free\b/.test(cls)) return;

      const isGfo = /\bgluten[_-]free[_-](?:version|option|variant|mod)\b/.test(cls);
      const containerText = $(el).text();

      if (containerText.length > 300) {
        // Pattern A — GF class on a section container: extract item names within
        $(el)
          .find("[class~='item'], [class*='menu-item'], [class*='food-item'], [class*='dish']")
          .each((_j, itemEl) => {
            const $item = $(itemEl);
            // Avoid double-counting nested item elements
            if ($item.parents("[class~='item']").length > 0) return;

            const $title = $item
              .find("[class*='title'], [class*='name'], h3, h4, h5")
              .first();
            // Split into lines and take the first non-price, non-empty line —
            // some plugins put the item name and price as sibling text nodes
            // inside the same title element (e.g. "Steak Frites*\n\n\t34.5").
            const rawTitleText = ($title.length ? $title : $item).text();
            const candidate =
              rawTitleText
                .split(/\n/)
                .map((l) => l.trim())
                .find((l) => l.length >= 2 && !/^\$?[\d.,]+$/.test(l)) ?? "";

            if (!isValidItemName(candidate)) return;
            const nameLower = candidate.toLowerCase();
            if (seenNames.has(nameLower)) return;
            seenNames.add(nameLower);

            items.push({
              name: candidate.slice(0, 255),
              section: null,
              isGlutenFree: !isGfo,
              isGlutenFreeOption: isGfo,
              rawText: candidate,
            });

            if (isGfo) hasGlutenFreeOption = true;
            else { hasGlutenFree = true; confidence = Math.max(confidence, 0.8); }
          });
      } else {
        // Pattern B — GF class on a small sibling element: walk UP to find the title
        let name = "";
        let $node = $(el).parent();

        for (let depth = 0; depth < 4 && !name; depth++) {
          if ($node.text().length > 800) break;

          const $title = $node
            .find("h2, h3, h4, h5, [class*='item-title'], [class*='item-name'], [class*='menu-title'], [class*='__title']")
            .first();

          if ($title.length) {
            const candidate = $title.text().trim();
            if (isValidItemName(candidate)) {
              name = candidate;
            }
          }
          $node = $node.parent();
        }

        if (!name) return;
        const nameLower = name.toLowerCase();
        if (seenNames.has(nameLower)) return;
        seenNames.add(nameLower);

        items.push({
          name: name.slice(0, 255),
          section: null,
          isGlutenFree: !isGfo,
          isGlutenFreeOption: isGfo,
          rawText: name,
        });

        if (isGfo) hasGlutenFreeOption = true;
        else { hasGlutenFree = true; confidence = Math.max(confidence, 0.8); }
      }
    });
  }

  // Tier 5 — GF-specific page: extract ALL h4 headings as GF items.
  // Used when the scraper navigated to a dedicated /gluten-free/ sub-page
  // where every listed item is GF by definition and has no per-item GF marker.
  // h3 = section headings (Starters, Salads, etc.), h4 = individual item names.
  if (opts?.pageIsGlutenFreeMenu) {
    const seenNames = new Set(items.map((i) => i.name.toLowerCase()));

    for (const block of blocks) {
      // Only h4 blocks — h3 are section dividers, h5 are sub-labels like "EXTRAS"
      if (!block.isHeading || block.headingLevel !== 4) continue;
      if (!isValidItemName(block.text)) continue;

      const nameLower = block.text.toLowerCase();
      if (seenNames.has(nameLower)) continue;
      seenNames.add(nameLower);

      items.push({
        name: block.text.slice(0, 255),
        section: block.section,
        isGlutenFree: true,
        isGlutenFreeOption: false,
        rawText: block.text,
      });
    }

    if (items.length > 0) {
      hasGlutenFree = true;
      confidence = Math.max(confidence, 0.9);
    }
  }

  return {
    hasGlutenFree,
    hasGlutenFreeOption,
    confidence,
    source: "menu_scrape",
    items,
  };
}

// Apply Yelp API attribute data as a secondary signal when scraping finds nothing
export function applyYelpAttributes(
  result: ClassifierResult,
  yelpAttributes: Record<string, boolean> | undefined,
): ClassifierResult {
  if (!yelpAttributes) return result;

  const yelpGf =
    yelpAttributes["gluten_free"] === true ||
    yelpAttributes["gluten_free_options"] === true;

  if (yelpGf && !result.hasGlutenFree && !result.hasGlutenFreeOption) {
    return {
      ...result,
      hasGlutenFreeOption: true,
      confidence: 0.7,
      source: "api_attribute",
    };
  }

  return result;
}
