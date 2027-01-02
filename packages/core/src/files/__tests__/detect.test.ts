import { describe, test, expect } from "bun:test";
import { detect, detectContentFormat, parseFormatFromExt, resolveParseFormat } from "../detect";

describe("parseFormatFromExt", () => {
  test(".json", () => {
    expect(parseFormatFromExt(".json")).toBe("json");
    expect(parseFormatFromExt(".JSON")).toBe("json");
  });

  test(".yaml and .yml", () => {
    expect(parseFormatFromExt(".yaml")).toBe("yaml");
    expect(parseFormatFromExt(".yml")).toBe("yaml");
  });

  test("unknown returns null", () => {
    expect(parseFormatFromExt(".txt")).toBeNull();
    expect(parseFormatFromExt(".po")).toBeNull();
    expect(parseFormatFromExt("")).toBeNull();
  });
});

describe("detectContentFormat", () => {
  test("plain nested object → vanilla", () => {
    expect(detectContentFormat({ a: { b: "c" } })).toBe("vanilla");
  });

  test("xcstrings shape", () => {
    const xc = {
      sourceLanguage: "en",
      version: "1.0",
      strings: {
        hello: { localizations: { en: { stringUnit: { state: "translated", value: "Hello" } } } },
      },
    };
    expect(detectContentFormat(xc as never)).toBe("xcstrings");
  });

  test("ARB with @key metadata", () => {
    const arb = {
      hello: "Hello {name}",
      "@hello": { description: "greeting", placeholders: { name: { type: "String" } } },
    };
    expect(detectContentFormat(arb as never)).toBe("arb");
  });

  test("ARB with only @@locale", () => {
    expect(detectContentFormat({ "@@locale": "en", greeting: "Hi" } as never)).toBe("arb");
  });

  test("FormatJS catalog", () => {
    const fj = { hak27d: { defaultMessage: "Save", description: "save button" } };
    expect(detectContentFormat(fj as never)).toBe("formatjs");
  });

  test("Lingui full mode", () => {
    const lg = { greeting: { translation: "Hello", message: "Hello", description: "" } };
    expect(detectContentFormat(lg as never)).toBe("lingui-full");
  });

  test("i18next plurals", () => {
    const i18 = { item_one: "{{count}} item", item_other: "{{count}} items" };
    expect(detectContentFormat(i18 as never)).toBe("i18next-plurals");
  });

  test("a single _other key without sibling stem is still vanilla", () => {
    const i18 = { item_other: "items" };
    expect(detectContentFormat(i18 as never)).toBe("vanilla");
  });

  test("non-object root is vanilla", () => {
    expect(detectContentFormat([] as never)).toBe("vanilla");
    expect(detectContentFormat(null as never)).toBe("vanilla");
  });
});

test("--format overrides the extension's parser", () => {
  expect(resolveParseFormat(".txt", "yaml")).toBe("yaml");
});

describe("detect (full resolution)", () => {
  test("vanilla JSON is supported", () => {
    const r = detect({ hello: "world" }, "auto");
    expect(r.content).toBe("vanilla");
    expect(r.supported).toBe(true);
  });

  test("ARB content with .json extension is refused on content", () => {
    const r = detect({ "@hello": {}, hello: "Hi" } as never, "auto");
    expect(r.content).toBe("arb");
    expect(r.supported).toBe(false);
    expect(r.refusalHint).toContain("Flutter ARB");
  });

  test("xcstrings refused", () => {
    const xc = { sourceLanguage: "en", version: "1.0", strings: {} };
    const r = detect(xc as never, "auto");
    expect(r.content).toBe("xcstrings");
    expect(r.supported).toBe(false);
  });

  test("compiled FormatJS (AST arrays) refused", () => {
    const compiled = { greeting: [{ type: 0, value: "Hello " }, { type: 1, value: "name" }] };
    expect(detectContentFormat(compiled as never)).toBe("formatjs-compiled");
    const r = detect(compiled as never, "auto");
    expect(r.supported).toBe(false);
    expect(r.refusalHint).toContain("compiled");
  });

  test("FormatJS supported", () => {
    const fj = { id1: { defaultMessage: "Save" } };
    const r = detect(fj as never, "auto");
    expect(r.content).toBe("formatjs");
    expect(r.supported).toBe(true);
  });

  test("--format raw-json bypasses content checks", () => {
    const xc = { sourceLanguage: "en", version: "1.0", strings: {} };
    const r = detect(xc as never, "raw-json");
    expect(r.supported).toBe(true);
    expect(r.content).toBe("vanilla");
  });

  test("i18next-plurals is supported (with downstream warning)", () => {
    const r = detect({ item_one: "x", item_other: "y" } as never, "auto");
    expect(r.content).toBe("i18next-plurals");
    expect(r.supported).toBe(true);
  });
});
