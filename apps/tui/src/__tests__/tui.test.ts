import { describe, it, expect, afterEach } from "bun:test";
import { mkdtempSync, rmSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { parseColor, type BoxRenderable, type SelectRenderable, type TextRenderable, type TextareaRenderable } from "@opentui/core";
import { createTestRenderer } from "@opentui/core/testing";
import { configSchema } from "@translate-local/core/config";
import { TranslationSession } from "@translate-local/core/session";
import { TlError } from "@translate-local/shared/errors";
import { mountApp } from "../index";
import { C } from "../theme";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

/** The app on a test renderer, with the mock adapter and temp databases. */
async function startApp({ sourceLang, targetLang, terms = [], arabic = {}, width = 120, height = 24 }: { sourceLang?: string; targetLang?: string; terms?: string[]; arabic?: Record<string, string>; width?: number; height?: number } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "tl-tui-"));
  const config = configSchema.parse({
    glossary: { dbPath: join(dir, "glossary.db") },
    context: { dbPath: join(dir, "context.db") },
    defaults: { sourceLang, targetLang },
  });
  const session = new TranslationSession(config, "mock");
  const glossary = session.glossaryStore;
  for (const term of terms) glossary.add({ sourceTerm: term, targetTerm: `${term}-fr`, sourceLang: "en", targetLang: "fr" });
  for (const [sourceTerm, targetTerm] of Object.entries(arabic)) glossary.add({ sourceTerm, targetTerm, sourceLang: "en", targetLang: "ar" });

  const t = await createTestRenderer({ width, height });
  cleanups.push(async () => {
    await t.dispose();
    // Windows can't delete a database that is still open.
    await session.dispose();
    rmSync(dir, { recursive: true, force: true });
  });
  mountApp({ config, session, glossaryStore: glossary, renderer: t.renderer }, () => {});
  await t.renderOnce();

  const settle = async () => {
    for (let i = 0; i < 3; i++) await t.renderOnce();
  };
  const find = <T>(id: string) => t.renderer.root.findDescendantById(id) as T;
  return {
    ...t,
    session,
    glossary,
    keys: t.mockInput,
    /** Press Ctrl+T and wait until `text` is on the screen. */
    pressTranslate: async (text: string) => {
      t.mockInput.pressKey("t", { ctrl: true });
      for (let i = 0; i < 100 && !t.captureCharFrame().includes(text); i++) {
        await Bun.sleep(10);
        await t.renderOnce();
      }
      // The error area takes the height of its message one frame after it shows.
      await settle();
    },
    settle,
    sourceText: () => find<TextareaRenderable>("translate-source").plainText,
    lang: (id: string) => find<SelectRenderable>(id).getSelectedOption()?.value,
    terms: () => glossary.list().map((e) => e.sourceTerm),
    statusDot: () => find<TextRenderable>("status-dot").fg,
    /** The source term of the highlighted glossary row. */
    highlighted: () => {
      const rows = find<BoxRenderable>("glossary-list").getChildren() as BoxRenderable[];
      const row = rows.find((r) => r.backgroundColor.equals(parseColor(C.selectionBg)));
      return row && glossary.list().find((e) => `row-${e.id}` === row.id)?.sourceTerm;
    },
    click: async (id: string) => {
      const { x, y } = find<BoxRenderable>(id);
      await t.mockMouse.click(x + 1, y);
      await t.renderOnce();
    },
  };
}

/** startApp() on the Glossary tab, with the first of `terms` highlighted. */
async function startGlossary(options: Parameters<typeof startApp>[0] = {}) {
  const app = await startApp(options);
  app.keys.pressTab();
  await app.renderOnce();
  return app;
}

describe("startup", () => {
  it("focuses the source pane, so typing works at once", async () => {
    const app = await startApp();
    await app.keys.typeText("hello");
    expect(app.sourceText()).toBe("hello");
  });

  it("Tab still switches tabs and returns to the source pane", async () => {
    const app = await startApp();
    await app.keys.typeText("ab");
    app.keys.pressTab();
    await app.renderOnce();
    expect(app.captureCharFrame()).toContain("SOURCE TERM");
    app.keys.pressTab();
    await app.renderOnce();
    expect(app.captureCharFrame()).toContain("Ctrl+T translate");
    expect(app.captureCharFrame()).not.toContain("SOURCE TERM");
    await app.keys.typeText("c");
    expect(app.sourceText()).toBe("abc");
  });
});

describe("glossary list keys", () => {
  const terms = ["one", "two", "three"];

  it("Up/Down move the highlight from the text inputs", async () => {
    const app = await startGlossary({ terms });
    const order = app.terms();
    expect(app.highlighted()).toBe(order[0]);
    app.keys.pressArrow("down");
    app.keys.pressArrow("down");
    expect(app.highlighted()).toBe(order[2]);
    await app.click("g-tgt-input");
    app.keys.pressArrow("up");
    expect(app.highlighted()).toBe(order[1]);
  });

  it.each(["g-from-picker", "g-to-picker"])("Up/Down only change the language while %s is focused", async (picker) => {
    const app = await startGlossary({ terms, sourceLang: "en" });
    const before = app.lang(picker);
    await app.click(picker);
    app.keys.pressArrow("down");
    expect(app.lang(picker)).not.toBe(before);
    expect(app.highlighted()).toBe(app.terms()[0]);
    app.keys.pressArrow("down");
    app.keys.pressArrow("up");
    app.keys.pressArrow("up");
    expect(app.lang(picker)).toBe(before);
    expect(app.highlighted()).toBe(app.terms()[0]);
    await app.click("g-src-input");
    app.keys.pressArrow("down");
    expect(app.highlighted()).toBe(app.terms()[1]);
    expect(app.lang(picker)).toBe(before);
  });

  it("Ctrl+D deletes the highlighted entry when the form is empty", async () => {
    const app = await startGlossary({ terms });
    const order = app.terms();
    app.keys.pressArrow("down");
    app.keys.pressKey("d", { ctrl: true });
    expect(app.terms()).toEqual([order[0], order[2]]);
  });

  it.each(["g-src-input", "g-tgt-input"])("Ctrl+D deletes nothing while %s holds text, whichever input is focused", async (filled) => {
    const app = await startGlossary({ terms });
    await app.click(filled);
    // One character with the cursor before it: the input's own Ctrl+D empties
    // the field, and that same key press must not reach the list.
    await app.keys.typeText("x");
    await app.click(filled === "g-src-input" ? "g-tgt-input" : "g-src-input");
    app.keys.pressKey("d", { ctrl: true });
    expect(app.terms()).toHaveLength(3);
    await app.click(filled);
    app.keys.pressKey("HOME");
    // Holding the key empties the field, then keeps repeating.
    for (let i = 0; i < 5; i++) app.keys.pressKey("d", { ctrl: true });
    expect(app.terms()).toHaveLength(3);
    app.keys.pressArrow("down");
    app.keys.pressKey("d", { ctrl: true });
    expect(app.terms()).toHaveLength(2);
  });

  it.each(["g-from-picker", "g-to-picker"])("Ctrl+D deletes nothing while %s is focused", async (picker) => {
    const app = await startGlossary({ terms });
    await app.click(picker);
    app.keys.pressKey("d", { ctrl: true });
    expect(app.terms()).toHaveLength(3);
  });

  it("Ctrl+D deletes nothing on the Translate tab", async () => {
    const app = await startApp({ terms });
    app.keys.pressKey("d", { ctrl: true });
    expect(app.terms()).toHaveLength(3);
  });
});

describe("glossary list", () => {
  it("shows right-to-left translations in their stored order, leaving BiDi to the terminal", async () => {
    const app = await startGlossary({ arabic: { docker: "Docker", api: "واجهة API 2" } });
    const frame = app.captureCharFrame();
    expect(frame).toMatch(/docker +Docker +\[en→ar\]/);
    expect(frame).toMatch(/api +واجهة API 2 +\[en→ar\]/);
  });
});

describe("glossary add form", () => {
  it.each([
    [undefined, "en"],
    ["auto", "en"],
    ["de", "de"],
  ])("with defaults.sourceLang %p, a quick add is stored under %s", async (sourceLang, expected) => {
    const app = await startGlossary({ sourceLang });
    await app.keys.typeText("new");
    await app.click("g-tgt-input");
    await app.keys.typeText("neu");
    app.keys.pressEnter();
    expect(app.glossary.list()).toMatchObject([{ sourceTerm: "new", targetTerm: "neu", sourceLang: expected, targetLang: "ar" }]);
  });

  it("focuses the source input after a save, so the next term can be typed at once", async () => {
    const app = await startGlossary();
    for (const [source, target] of [["one", "eins"], ["two", "zwei"]]) {
      await app.keys.typeText(source);
      await app.click("g-tgt-input");
      await app.keys.typeText(target);
      app.keys.pressEnter();
    }
    expect(app.terms().sort()).toEqual(["one", "two"]);
  });

  it.each([80, 90, 120])("keeps the SRC and TGT labels at %d columns, also with right-to-left previews", async (width) => {
    const app = await startGlossary({ width });
    const row = () => app.captureCharFrame().split("\n").find((l) => l.includes("SRC")) ?? "";
    expect(row()).toMatch(/^SRC source term +TGT target term/);
    await app.keys.typeText("مرحبا");
    await app.click("g-tgt-input");
    await app.keys.typeText("استخدامات المستخدمين");
    await app.renderOnce();
    expect(row()).toMatch(/^SRC مرحبا +→ مرحبا +TGT .*→ استخدامات ال/);
    // A preview too long for its column is cut there, not wrapped into the row below.
    expect(app.captureCharFrame()).toMatch(/\nFROM  ▶ en +English +→  TO  ▶ ar +Arabic +\[Enter\] \+ Add *\n/);
  });
});

describe("translate status line", () => {
  /** Translate "Hi {name}" with an adapter that answers `answer`, and wait for the result. */
  async function translate(answer: (source: string) => string, width?: number) {
    const app = await startApp({ sourceLang: "en", width });
    app.session.adapter.translate = async ({ source }) => ({ translated: answer(source), metadata: { adapter: "mock", durationMs: 12345 } });
    // A matched term, so the line has coverage to show ("ar" is the default target).
    app.glossary.add({ sourceTerm: "Hi", targetTerm: "Salut", sourceLang: "en", targetLang: "ar" });
    await app.keys.typeText("Hi {name}");
    await app.pressTranslate("Coverage");
    const line = app.captureCharFrame().split("\n").find((l) => l.includes("●")) ?? "";
    return { line, dot: app.statusDot() };
  }

  it.each([80, 120])("warns about a lost placeholder and keeps coverage and duration at %d columns", async (width) => {
    const { line, dot } = await translate(() => "Salut", width);
    expect(line).toMatch(/● Placeholders: not all kept  ·  Coverage 100%  ·  \d+ms/);
    expect(dot.equals(parseColor(C.amber))).toBe(true);
  });

  it("shows no warning when every placeholder is kept", async () => {
    const { line, dot } = await translate((source) => source.replace("Hi", "Salut"));
    expect(line).toMatch(/● Coverage 100%  ·  \d+ms/);
    expect(line).not.toContain("Placeholders");
    expect(dot.equals(parseColor(C.accent))).toBe(true);
  });

  it.each([80, 120])("shows a whole error and its hint at %d columns, then one line again", async (width) => {
    const app = await startApp({ sourceLang: "en", width });
    const adapter = app.session.adapter.translate;
    app.session.adapter.translate = async () => {
      throw new TlError("ADAPTER_UNAVAILABLE", "Ollama is not reachable at http://127.0.0.1:1", "Ensure Ollama is running: ollama serve. Then press the translate shortcut again to retry the same text.");
    };
    await app.keys.typeText("hello");
    await app.pressTranslate("retry the same text.");
    const shown = app.captureCharFrame().replace(/\s+/g, " ");
    expect(shown).toContain("Ctrl+T translate · Tab switch · Ctrl+Q quit● Error Ollama is not reachable at http://127.0.0.1:1 Ensure Ollama is running: ollama serve. Then press the translate shortcut again to retry the same text.");
    expect(app.statusDot().equals(parseColor(C.red))).toBe(true);

    app.session.adapter.translate = adapter;
    await app.pressTranslate("ms");
    expect(app.captureCharFrame()).not.toContain("Ollama");
    expect(app.captureCharFrame()).toMatch(/Ctrl\+Q quit *● \d+ms/);
  });

  it.each([
    ["an HTML page", `Ollama returned HTTP 404: ${"<p>\n  not found\n</p>\n".repeat(50)}END.png`],
    ["a long path", `Image not found: /${"directory/".repeat(60)}END.png`],
    ["wide characters", `${"界".repeat(400)}END.png`],
  ])("scrolls a message that holds %s, with the panes and the hint still on an 80x16 screen", async (_, message) => {
    const app = await startApp({ sourceLang: "en", width: 80, height: 16 });
    app.session.adapter.translate = async () => {
      throw new TlError("TRANSLATION_FAILED", message, "Check that the model is available: ollama list");
    };
    await app.keys.typeText("hello");
    await app.pressTranslate("ollama list");
    const layout = /^┌─ SOURCE .*\n│hello .*\n(│.*\n)*└.*\n Ctrl\+T translate.*● Error *\n(.*\n){5}Check that the model is available: ollama list/m;
    expect(app.captureCharFrame()).toMatch(layout);
    expect(app.captureCharFrame()).toContain(message.slice(0, 15));
    expect(app.captureCharFrame()).not.toContain("END.png");
    for (let i = 0; i < 300; i++) await app.mockMouse.scroll(5, 11, "down");
    await app.renderOnce();
    expect(app.captureCharFrame()).toMatch(layout);
    expect(app.captureCharFrame()).toContain("END.png");
  });

  it("keeps every character and space of a message that wraps inside a word", async () => {
    const app = await startApp({ sourceLang: "en", width: 80 });
    // An odd offset, so the line breaks fall inside the emoji's surrogate pairs and next to the spaces.
    const message = `Image not found: /tmp/x${"😀".repeat(70)}/two  spaces.png ${"y".repeat(70)}  ${"z".repeat(90)}  end`;
    app.session.adapter.translate = async () => {
      throw new TlError("IMAGE_NOT_FOUND", message, "The hint");
    };
    await app.keys.typeText("hello");
    await app.pressTranslate("The hint");
    const frame = app.captureCharFrame();
    expect(frame.match(/😀/g)).toHaveLength(70);
    expect(frame).toContain("/two  spaces.png");
    const shown = frame.slice(frame.indexOf("Image not found"), frame.indexOf("The hint"));
    expect(shown.replace(/\s/g, "")).toBe(message.replace(/\s/g, ""));
  });

  it("wraps the error again when the terminal is resized", async () => {
    const app = await startApp({ sourceLang: "en", width: 120 });
    app.session.adapter.translate = async () => {
      throw new TlError("TRANSLATION_FAILED", `${"word ".repeat(20)}end`, "The hint");
    };
    await app.keys.typeText("hello");
    await app.pressTranslate("The hint");
    expect(app.captureCharFrame()).toMatch(/word end *\nThe hint/);
    app.resize(80, 24);
    await app.settle();
    expect(app.captureCharFrame()).toMatch(/● Error *\n(word )+ *\n(word )+end *\nThe hint/);
  });
});

describe("default languages the selectors don't list", () => {
  const addEntry = async (app: Awaited<ReturnType<typeof startApp>>) => {
    await app.click("g-src-input");
    await app.keys.typeText("house");
    await app.click("g-tgt-input");
    await app.keys.typeText("Haus");
    app.keys.pressEnter();
    await app.renderOnce();
  };

  it.each([
    [{ sourceLang: "eng" }, "source", "eng"],
    [{ targetLang: "arabic" }, "target", "arabic"],
    [{ targetLang: "auto" }, "target", "auto"],
  ])("with defaults %p, Ctrl+T reports the code and translates nothing", async (defaults, side, code) => {
    const app = await startApp({ ...defaults, width: 80 });
    let calls = 0;
    const translate = app.session.adapter.translate.bind(app.session.adapter);
    app.session.adapter.translate = (request) => (calls++, translate(request));
    expect(app.captureCharFrame()).toContain(`Unsupported: ${code}`);
    await app.keys.typeText("hello");
    await app.pressTranslate("config.jsonc");
    const shown = app.captureCharFrame().replace(/\s+/g, " ");
    expect(shown).toContain(`● Error Unsupported ${side} language: "${code}" Pick another one above, or fix defaults.${side}Lang in config.jsonc`);
    expect(calls).toBe(0);

    await app.click(`translate-${side === "source" ? "from" : "to"}-select`);
    app.keys.pressArrow("down");
    await app.click("translate-source");
    await app.pressTranslate("ms");
    expect(app.captureCharFrame()).not.toContain("Unsupported");
    expect(calls).toBe(1);
  });

  it.each([
    [{ sourceLang: "eng" }, "g-from-picker", { sourceLang: "af", targetLang: "ar" }],
    [{ targetLang: "arabic" }, "g-to-picker", { sourceLang: "en", targetLang: "af" }],
  ])("with defaults %p, a glossary entry is saved only after a language is picked", async (defaults, picker, saved) => {
    const app = await startGlossary({ ...defaults, width: 80 });
    expect(app.captureCharFrame()).toContain("Unsupported: ");
    expect(app.captureCharFrame()).toContain("Pick a language first");
    await addEntry(app);
    expect(app.terms()).toEqual([]);

    await app.click(picker);
    app.keys.pressArrow("down");
    await app.renderOnce();
    expect(app.captureCharFrame()).toContain("[Enter] + Add");
    // The text typed before is still in the form.
    await app.click("g-tgt-input");
    app.keys.pressEnter();
    expect(app.glossary.list()).toMatchObject([{ sourceTerm: "house", targetTerm: "Haus", ...saved }]);
  });

  it.each([
    ["EN", "en"],
    ["zh-TW", "zh-tw"],
    ["pt-BR", "pt-BR"],
  ])("accepts %s, which the CLI supports, as %s", async (code, expected) => {
    const app = await startGlossary({ sourceLang: code, targetLang: code });
    for (const id of ["translate-from-select", "translate-to-select", "g-from-picker", "g-to-picker"]) expect(app.lang(id)).toBe(expected);
    await addEntry(app);
    expect(app.glossary.list()).toMatchObject([{ sourceLang: expected, targetLang: expected }]);
  });
});
