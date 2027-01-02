import type { JsonValue } from "./walk";

export type ParseFormat = "json" | "yaml";

export type ContentFormat =
  | "vanilla"           // plain nested JSON / YAML — supported (includes lingui-minimal)
  | "i18next-plurals"   // i18next v4 plural-key suffix style — supported; groups regenerated per target locale
  | "lingui-full"       // { id: { translation, message, description, origin } } — refused
  | "formatjs"          // { id: { defaultMessage, description } } — supported (defaultMessage translated as ICU)
  | "formatjs-compiled" // { id: [{ type: 0, value: "..." }, ...] } — compiled AST, refused
  | "arb"               // Flutter ARB with @key metadata — refused
  | "xcstrings";        // Apple String Catalog — refused

export type FormatOverride =
  | "auto"
  | "json"
  | "yaml"
  | "raw-json"
  | "raw-yaml";

export type DetectResult = {
  content: ContentFormat;
  supported: boolean;
  refusalHint?: string;
};

const I18NEXT_PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;

export function parseFormatFromExt(ext: string): ParseFormat | null {
  const lower = ext.toLowerCase();
  if (lower === ".json") return "json";
  if (lower === ".yaml" || lower === ".yml") return "yaml";
  return null;
}

export function resolveParseFormat(ext: string, override: FormatOverride): ParseFormat | null {
  if (override === "json" || override === "raw-json") return "json";
  if (override === "yaml" || override === "raw-yaml") return "yaml";
  return parseFormatFromExt(ext);
}

export function detectContentFormat(root: JsonValue): ContentFormat {
  if (root === null || typeof root !== "object" || Array.isArray(root)) {
    return "vanilla";
  }
  const obj = root as { [k: string]: JsonValue };

  if (
    typeof obj.sourceLanguage === "string" &&
    typeof obj.strings === "object" &&
    obj.strings !== null
  ) {
    return "xcstrings";
  }

  // `formatjs compile --ast` output: every message is a parsed AST array. Walking
  // it would translate argument names and type tags.
  for (const v of Object.values(obj)) {
    if (Array.isArray(v) && v.length > 0 && v.every((e) => e !== null && typeof e === "object" && !Array.isArray(e) && typeof (e as { type?: unknown }).type === "number")) {
      return "formatjs-compiled";
    }
  }

  for (const k of Object.keys(obj)) {
    if (/^@[^@]/.test(k) || k === "@@locale" || k === "@@last_modified") {
      return "arb";
    }
  }

  for (const v of Object.values(obj)) {
    if (
      v !== null &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      typeof (v as { defaultMessage?: unknown }).defaultMessage === "string"
    ) {
      return "formatjs";
    }
  }

  for (const v of Object.values(obj)) {
    if (
      v !== null &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      typeof (v as { translation?: unknown }).translation === "string" &&
      typeof (v as { message?: unknown }).message === "string"
    ) {
      return "lingui-full";
    }
  }

  if (hasI18nextPluralKeys(obj)) return "i18next-plurals";

  return "vanilla";
}

function hasI18nextPluralKeys(node: JsonValue): boolean {
  if (node === null || typeof node !== "object") return false;
  if (Array.isArray(node)) {
    for (const item of node) if (hasI18nextPluralKeys(item)) return true;
    return false;
  }
  // A plural-suffixed key counts when any other sibling shares its stem —
  // either the bare stem itself or another suffixed form.
  const stemCounts = new Map<string, number>();
  const suffixedStems: string[] = [];
  for (const key of Object.keys(node)) {
    const stem = key.replace(I18NEXT_PLURAL_SUFFIX, "");
    if (stem !== key) suffixedStems.push(stem);
    stemCounts.set(stem, (stemCounts.get(stem) ?? 0) + 1);
  }
  for (const stem of suffixedStems) {
    if ((stemCounts.get(stem) ?? 0) >= 2) return true;
  }
  for (const child of Object.values(node)) {
    if (hasI18nextPluralKeys(child)) return true;
  }
  return false;
}

export function detect(root: JsonValue, override: FormatOverride): DetectResult {
  if (override === "raw-json" || override === "raw-yaml") return { content: "vanilla", supported: true };

  const content = detectContentFormat(root);

  switch (content) {
    case "vanilla":
    case "i18next-plurals":
    case "formatjs":
      return { content, supported: true };
    case "arb":
      return {
        content,
        supported: false,
        refusalHint:
          "Flutter ARB files contain @key metadata (descriptions, placeholder types) and an @@locale that need format-specific handling. Pass --format raw-json to translate every leaf anyway (may corrupt metadata).",
      };
    case "xcstrings":
      return {
        content,
        supported: false,
        refusalHint:
          "Apple String Catalog (.xcstrings) files have a per-locale state machine that needs format-specific handling. Pass --format raw-json to translate every leaf anyway.",
      };
    case "formatjs-compiled":
      return {
        content,
        supported: false,
        refusalHint:
          "This is a compiled FormatJS catalog (message ASTs). Translate the extracted source catalog ({ id: { defaultMessage } }) and compile it instead.",
      };
    case "lingui-full":
      return {
        content,
        supported: false,
        refusalHint:
          "Lingui full-mode catalogs need format-specific handling. Use lingui-minimal mode, or pass --format raw-json.",
      };
  }
}
