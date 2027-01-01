import { describe, it, expect, afterEach } from "bun:test";
import { mkdtempSync, rmSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { parseColor, type BoxRenderable, type SelectRenderable, type TextRenderable, type TextareaRenderable } from "@opentui/core";
import { createTestRenderer } from "@opentui/core/testing";
import { configSchema } from "@translate-local/core/config";
import { TranslationSession } from "@translate-local/core/session";
import { mountApp } from "../index";
import { C } from "../theme";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

/** The app on a test renderer, with the mock adapter and temp databases. */
async function startApp({ sourceLang, terms = [], arabic = {}, width = 120 }: { sourceLang?: string; terms?: string[]; arabic?: Record<string, string>; width?: number } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "tl-tui-"));
  const config = configSchema.parse({
    glossary: { dbPath: join(dir, "glossary.db") },
    context: { dbPath: join(dir, "context.db") },
    defaults: { sourceLang },
  });
  const session = new TranslationSession(config, "mock");
  const glossary = session.glossaryStore;
  for (const term of terms) glossary.add({ sourceTerm: term, targetTerm: `${term}-fr`, sourceLang: "en", targetLang: "fr" });
  for (const [sourceTerm, targetTerm] of Object.entries(arabic)) glossary.add({ sourceTerm, targetTerm, sourceLang: "en", targetLang: "ar" });

  const t = await createTestRenderer({ width, height: 24 });
  cleanups.push(async () => {
    await t.dispose();
    // Windows can't delete a database that is still open.
    await session.dispose();
    rmSync(dir, { recursive: true, force: true });
  });
  mountApp({ config, session, glossaryStore: glossary, renderer: t.renderer }, () => {});
  await t.renderOnce();

  const find = <T>(id: string) => t.renderer.root.findDescendantById(id) as T;
  return {
    ...t,
    session,
    glossary,
    keys: t.mockInput,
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
    app.keys.pressKey("t", { ctrl: true });
    for (let i = 0; i < 100 && !app.captureCharFrame().includes("Coverage"); i++) {
      await Bun.sleep(10);
      await app.renderOnce();
    }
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
});
