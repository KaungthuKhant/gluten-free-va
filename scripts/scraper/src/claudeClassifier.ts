import Anthropic from "@anthropic-ai/sdk";
import type { ClassifierResult } from "@gluten-free/types";

const MODEL = "claude-haiku-4-5-20251001";

// Room for a full item list — 1024 truncated large menus mid-JSON, which then
// failed to parse and silently dropped every item; 4096 still truncated big
// steakhouse menus (Bookbinder's). Stays under the SDK's non-streaming cap.
const MAX_OUTPUT_TOKENS = 12_000;

// Claude's PDF limit is 32 MB per request; base64 inflates by ~4/3.
export const MAX_PDF_BYTES = 20 * 1024 * 1024;

// ~25k tokens — long allergen guides fit; callers log when text is cut.
export const MAX_TEXT_CHARS = 100_000;

let client: Anthropic | null = null;
function getClient(): Anthropic {
  client ??= new Anthropic(); // reads ANTHROPIC_API_KEY from env
  return client;
}

export function hasAnthropicKey(): boolean {
  return Boolean(process.env["ANTHROPIC_API_KEY"]);
}

const SYSTEM_PROMPT = `You are a dietary restriction analyst. You will be given a restaurant menu — as extracted text, a PDF, or screenshots of the restaurant's web page. Identify gluten-free information and return structured JSON.

Definitions:
- "gluten_free": The menu explicitly marks the item gluten-free (e.g. "GF", "gluten free", a GF icon explained by a legend) or it appears in a dedicated gluten-free section.
- "gluten_free_option": The menu explicitly says the item can be made gluten-free (e.g. "sub GF bun", "GF crust available +$3", "GFO", "gluten-free upon request").

Rules:
- Only report what the menu states in words about gluten. Do not infer from ingredients or cooking method: "grilled instead of fried" or "no bun" is NOT a gluten-free option unless the menu says gluten-free/GF.
- Every item needs "evidence": a short verbatim quote from the menu that contains the gluten-free wording for that item (e.g. "Grilled Salmon (GF)", "Gluten Free Crust +$3", or the GF section heading it sits under). When the marker is a separate tag or abbreviation beside the item, write the item name followed by the marker exactly as shown (e.g. "Chicken Wings GF"). If no gluten-free wording or marker applies to the item, leave it out.
- One-day events, limited promotions and catering-only offers are not the regular menu: leave those items out and mention them in allergenSummary.
- If the content is not a menu (a splash page, an error or closed notice, a page with no food listed), return no items, both flags false, and say so in allergenSummary.

Return ONLY valid JSON — no markdown, no explanation — matching this exact shape:
{
  "hasGlutenFree": boolean,
  "hasGlutenFreeOption": boolean,
  "confidence": number,
  "allergenSummary": string,
  "items": [
    {
      "name": string,
      "section": string | null,
      "isGlutenFree": boolean,
      "isGlutenFreeOption": boolean,
      "evidence": string,
      "allergenNotes": string | null
    }
  ]
}

List only gluten-free and gluten-free-option items, not the whole menu.
confidence is 0.0–1.0: how confident you are based on how explicit the menu is about gluten-free options.
allergenSummary is 1–2 sentences summarizing the GF situation (e.g. "Dedicated GF menu with 6 items. Kitchen notes shared fryer risk.").`;

export type MenuInput =
  | { kind: "text"; text: string }
  | { kind: "pdf"; data: Buffer }
  | { kind: "images"; pngs: Buffer[] };

interface ParsedResponse {
  hasGlutenFree: boolean;
  hasGlutenFreeOption: boolean;
  confidence: number;
  allergenSummary: string;
  items: Array<{
    name: string;
    section: string | null;
    isGlutenFree: boolean;
    isGlutenFreeOption: boolean;
    evidence?: string;
    allergenNotes: string | null;
  }>;
}

// An item is only kept when Claude quotes menu text that actually mentions gluten.
const GF_EVIDENCE = /gluten|\bgf\b|\bgfo\b|celiac|coeliac/i;

function buildContent(input: MenuInput, restaurantName: string): Anthropic.ContentBlockParam[] {
  const header = `Restaurant: ${restaurantName}`;

  switch (input.kind) {
    case "text":
      return [
        { type: "text", text: `${header}\n\nMenu text:\n${input.text.slice(0, MAX_TEXT_CHARS)}` },
      ];
    case "pdf":
      return [
        {
          type: "document",
          source: {
            type: "base64",
            media_type: "application/pdf",
            data: input.data.toString("base64"),
          },
        },
        { type: "text", text: `${header}\n\nThe attached PDF is this restaurant's menu.` },
      ];
    case "images":
      return [
        ...input.pngs.map(
          (png): Anthropic.ImageBlockParam => ({
            type: "image",
            source: { type: "base64", media_type: "image/png", data: png.toString("base64") },
          }),
        ),
        {
          type: "text",
          text: `${header}\n\nThese are screenshots of the restaurant's web page, top to bottom. Its menu may be shown as images.`,
        },
      ];
  }
}

// Haiku sometimes wraps JSON in ```json fences despite the instruction.
function extractJson(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced?.[1]) return fenced[1];
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  return start !== -1 && end > start ? raw.slice(start, end + 1) : raw;
}

function isParsedResponse(v: unknown): v is ParsedResponse {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o["hasGlutenFree"] === "boolean" &&
    typeof o["hasGlutenFreeOption"] === "boolean" &&
    typeof o["confidence"] === "number" &&
    Array.isArray(o["items"])
  );
}

export async function classifyWithClaude(
  input: MenuInput,
  restaurantName: string,
): Promise<ClassifierResult> {
  const response = await getClient().messages.create({
    model: MODEL,
    max_tokens: MAX_OUTPUT_TOKENS,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: buildContent(input, restaurantName) }],
  });

  if (response.stop_reason === "max_tokens") {
    throw new Error("Claude response truncated (max_tokens) — menu too large to classify");
  }

  const raw = response.content
    .map((b) => (b.type === "text" ? b.text : ""))
    .join("");

  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJson(raw));
  } catch {
    throw new Error(`Claude returned invalid JSON: ${raw.slice(0, 120)}`);
  }
  if (!isParsedResponse(parsed)) {
    throw new Error("Claude JSON did not match the expected shape");
  }

  const items = parsed.items
    .filter((item) => typeof item?.name === "string" && item.name.trim().length >= 2)
    .filter((item) => typeof item.evidence === "string" && GF_EVIDENCE.test(item.evidence))
    .map((item) => ({
      name: item.name.trim(),
      section: item.section ?? null,
      isGlutenFree: item.isGlutenFree === true,
      isGlutenFreeOption: item.isGlutenFreeOption === true && item.isGlutenFree !== true,
      rawText: [item.evidence, item.allergenNotes].filter(Boolean).join(" — "),
    }))
    .filter((item) => item.isGlutenFree || item.isGlutenFreeOption);

  // Flags follow the surviving evidence-backed items, so a flag Claude set
  // without quotable GF text cannot reach the site. A menu-wide GF statement
  // with no per-item markers still counts if Claude flagged it AND the summary
  // itself mentions gluten-free (e.g. "All pizzas available on GF crust").
  const summaryBacked =
    items.length === 0 && /gluten[- ]free|\bgf\b/i.test(parsed.allergenSummary ?? "") &&
    !/\b(?:no|not|does not|doesn't|without)\b[^.]{0,60}gluten/i.test(parsed.allergenSummary ?? "");

  return {
    hasGlutenFree: items.some((i) => i.isGlutenFree) || (summaryBacked && parsed.hasGlutenFree),
    hasGlutenFreeOption:
      items.some((i) => i.isGlutenFreeOption) || (summaryBacked && parsed.hasGlutenFreeOption),
    confidence: Math.min(1, Math.max(0, parsed.confidence)),
    allergenSummary: parsed.allergenSummary,
    source: "menu_scrape",
    items,
  };
}

// ─── Review mentions (Phase 4) ─────────────────────────────────────────────────

export type ReviewVerdict = "gf" | "gfo" | "none" | "unclear";

const REVIEW_SYSTEM_PROMPT = `You judge whether a restaurant offers gluten-free food, using excerpts from customer reviews that mention gluten.

Return ONLY valid JSON, no markdown:
{ "verdict": "gf" | "gfo" | "none" | "unclear", "summary": string }

- "gf": reviewers say the restaurant has gluten-free dishes or a gluten-free menu, or is celiac-friendly.
- "gfo": reviewers say dishes can be made gluten-free (GF bun, GF crust, substitutions on request).
- "none": reviewers say there are no gluten-free options, or that gluten-free requests were refused or made them sick.
- "unclear": mentions are passing, contradictory, or about something else.

summary: one sentence in your own words for a diner, e.g. "Several reviewers mention a dedicated gluten-free menu." Never quote reviews, never name reviewers.`;

export async function judgeReviewMentions(
  excerpts: string[],
  restaurantName: string,
): Promise<{ verdict: ReviewVerdict; summary: string }> {
  const response = await getClient().messages.create({
    model: MODEL,
    max_tokens: 300,
    system: REVIEW_SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: `Restaurant: ${restaurantName}\n\nReview excerpts:\n${excerpts.map((e, i) => `${i + 1}. ${e}`).join("\n")}`,
      },
    ],
  });

  const raw = response.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJson(raw));
  } catch {
    throw new Error(`Claude returned invalid JSON: ${raw.slice(0, 120)}`);
  }
  const o = parsed as { verdict?: unknown; summary?: unknown };
  const verdicts: ReviewVerdict[] = ["gf", "gfo", "none", "unclear"];
  if (!verdicts.includes(o.verdict as ReviewVerdict) || typeof o.summary !== "string") {
    throw new Error("Claude review judgement did not match the expected shape");
  }
  return { verdict: o.verdict as ReviewVerdict, summary: o.summary };
}

// ─── Chain allergen charts ─────────────────────────────────────────────────────
//
// Most chains publish an allergen matrix (rows = items, columns = allergens,
// a mark where the item contains it) rather than labelling items gluten-free.
// Product rule: an item with no wheat/gluten mark in the chain's own chart
// counts as gluten-free, stored with gfSource "allergen_chart" so the site can
// say where it came from.

// Reading a matrix means keeping rows and columns aligned across a dense
// table. Haiku misread them (breaded chicken and sandwiches came back as
// "no wheat"), so charts use a stronger model; it's a few calls per brand.
const CHART_MODEL = "claude-sonnet-5-5";
// Big charts (Waffle House) list 150+ rows; streaming allows a limit this large.
const CHART_MAX_OUTPUT_TOKENS = 32_000;
const CHART_MAX_ITEMS = 60;
const CHART_MIN_ITEMS = 3;
const CHART_CONFIDENCE = 0.6;

const CHART_SYSTEM_PROMPT = `You transcribe a chain restaurant's official allergen chart (an allergen matrix: menu items as rows, allergens as columns, a mark such as ✓, ●, X or "Y" where the item contains that allergen).

Return ONLY valid JSON, no markdown:
{
  "isAllergenChart": boolean,
  "glutenColumn": string | null,
  "rows": [ { "name": string, "section": string | null, "kind": "entree" | "side" | "dessert" | "drink" | "condiment" | "topping", "glutenCell": string } ],
  "crossContactNote": string | null
}

- isAllergenChart: true only if there is a per-item allergen table with a wheat or gluten column. Nutrition-only tables (calories, fat, sodium), ingredient lists and hub pages are false.
- glutenColumn: the exact header text of the wheat/gluten column (e.g. "Wheat", "Gluten", "Wheat/Gluten").
- rows: transcribe every row of the table, up to 250, with the item name exactly as written and the exact content of its wheat/gluten cell: the mark as shown ("✓", "●", "X", "Y", "May contain"), or "" when the cell is empty. Read each cell from the correct column; do not guess. If you cannot read a cell with certainty, write "unreadable".
- kind: what the row is. Sauces, dressings, seasonings and syrups are "condiment"; single ingredients or add-ons (lettuce, cheese slice, bacon strip, peppers) are "topping".
- crossContactNote: one sentence in your own words summarizing any warning the chart gives about cross-contact, shared fryers or celiac disease; null if there is none.

If isAllergenChart is false, return glutenColumn null and no rows.`;

interface ParsedChartRow {
  name?: unknown;
  section?: unknown;
  kind?: unknown;
  glutenCell?: unknown;
}

interface ParsedChart {
  isAllergenChart: boolean;
  glutenColumn: string | null;
  rows: ParsedChartRow[];
  crossContactNote: string | null;
}

function isParsedChart(v: unknown): v is ParsedChart {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  return typeof o["isAllergenChart"] === "boolean" && Array.isArray(o["rows"]);
}

// Only meals count: a chain with GF ketchup and lettuce has no GF food.
const FOOD_KINDS = new Set(["entree", "side", "dessert"]);
// Backstop for drinks the model files under the wrong kind.
const DRINK_NAME =
  /\b(?:coke|coca-cola|pepsi|sprite|fanta|dr\.? pepper|mountain dew|root beer|icee|slush|lemonade|tea|coffee|juice|milk|soda|water|punch|powerade|gatorade|pibb)\b/i;
// An empty cell means "no wheat"; anything else is a mark, a warning or unreadable.
const UNMARKED_CELL = /^\s*(?:-|–|—|no|n|none|0)?\s*$/i;
// Items that are wheat-based nearly everywhere. ("Hot dog" and "tortilla" are
// left out: charts list the sausage apart from its bun, and corn tortillas exist.) If one comes back unmarked,
// the columns were misread, so the whole chart is rejected, not just the item.
const OBVIOUS_WHEAT =
  /\b(?:buns?|breads?|breaded|battered|sandwich(?:es)?|subs?|waffles?|pancakes?|biscuits?|croissants?|bagels?|muffins?|toast|pretzels?|potstickers?|dumplings?|shumai|nuggets?|pasta|noodles?|crusts?|pizzas?|grilled cheese|cookies?|cakes?|donuts?|doughnuts?|brownies?|croutons?)\b/i;
// "Turkey Club (No Bread)" and "Pancake Syrup" are legitimately wheat-free.
const WHEAT_REMOVED = /\b(?:no|without|bunless)\s+(?:bread|bun)s?\b|lettuce wrap|\bsyrup\b/i;

function emptyChartResult(): ClassifierResult {
  return { hasGlutenFree: false, hasGlutenFreeOption: false, confidence: 0, source: "allergen_chart", items: [] };
}

export class ChartRejectedError extends Error {}

export async function classifyAllergenChart(input: MenuInput, brand: string): Promise<ClassifierResult> {
  const content = buildContent(input, brand);
  content.push({ type: "text", text: "This is expected to be the chain's allergen chart." });

  const response = await getClient()
    .messages.stream({
      model: CHART_MODEL,
      max_tokens: CHART_MAX_OUTPUT_TOKENS,
      system: CHART_SYSTEM_PROMPT,
      messages: [{ role: "user", content }],
    })
    .finalMessage();
  if (response.stop_reason === "max_tokens") {
    throw new Error("Claude allergen-chart response truncated (max_tokens)");
  }

  const raw = response.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJson(raw));
  } catch {
    throw new Error(`Claude returned invalid JSON: ${raw.slice(0, 120)}`);
  }
  if (!isParsedChart(parsed)) throw new Error("Claude allergen-chart JSON did not match the expected shape");

  const column = parsed.glutenColumn ?? "";
  if (!parsed.isAllergenChart || !/gluten|wheat/i.test(column)) return emptyChartResult();

  // Code, not the model, decides which rows count as GF.
  const rows = parsed.rows
    .filter((r) => typeof r?.name === "string" && r.name.trim().length >= 2 && typeof r.glutenCell === "string")
    .map((r) => ({
      name: (r.name as string).trim(),
      section: typeof r.section === "string" ? r.section : null,
      kind: typeof r.kind === "string" ? r.kind : "",
      cell: r.glutenCell as string,
    }));

  // If nothing is marked, the marks were lost (icons that didn't survive
  // extraction), and "unmarked" means nothing.
  const marked = rows.filter((r) => !UNMARKED_CELL.test(r.cell) && !/unreadable/i.test(r.cell));
  if (marked.length === 0) return emptyChartResult();

  const unmarked = rows.filter((r) => UNMARKED_CELL.test(r.cell));
  const contradiction = unmarked.find((r) => OBVIOUS_WHEAT.test(r.name) && !WHEAT_REMOVED.test(r.name));
  if (contradiction) {
    throw new ChartRejectedError(
      `allergen chart rejected: "${contradiction.name}" read as no wheat — columns likely misread`,
    );
  }

  const seen = new Set<string>();
  const items = unmarked
    .filter((r) => FOOD_KINDS.has(r.kind) && !DRINK_NAME.test(r.name))
    .filter((r) => {
      const key = r.name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, CHART_MAX_ITEMS)
    .map((r) => ({
      name: r.name,
      section: r.section,
      isGlutenFree: true,
      isGlutenFreeOption: false,
      rawText: `No mark in the "${column}" column of ${brand}'s allergen chart`,
    }));
  if (items.length < CHART_MIN_ITEMS) return emptyChartResult();

  const note = parsed.crossContactNote?.trim();
  return {
    hasGlutenFree: true,
    hasGlutenFreeOption: false,
    confidence: CHART_CONFIDENCE,
    source: "allergen_chart",
    allergenSummary:
      `${items.length} menu items have no wheat or gluten marked in the chain's allergen chart ` +
      `(${marked.length} items are marked).` +
      (note ? ` ${note}` : " Not labelled gluten-free by the chain; ask about cross-contact."),
    items,
  };
}
