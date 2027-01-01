import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { GlossaryStore, matchTerms } from "../glossary";
import { rmSync } from "fs";
import { Database } from "bun:sqlite";
import { join } from "path";
import { tmpdir } from "os";
import type { GlossaryEntry } from "@translate-local/shared/types";

describe("matchTerms", () => {
  const entry = (sourceTerm: string, targetTerm: string): GlossaryEntry => ({
    id: "1",
    sourceTerm,
    targetTerm,
    sourceLang: "en",
    targetLang: "ar",
  });

  it("terminates and matches nothing for an empty term (zero-width regex hang)", () => {
    const hits = matchTerms("hello, world 123", [entry("", "x")]);
    expect(hits).toHaveLength(0);
  });

  it("terminates for a whitespace-only term", () => {
    const hits = matchTerms("hello, world", [entry("   ", "x")]);
    expect(hits).toHaveLength(0);
  });

  it("finds a simple term", () => {
    const hits = matchTerms("The API is fast", [entry("API", "واجهة برمجة")]);
    expect(hits).toHaveLength(1);
    expect(hits[0].startIndex).toBe(4);
    expect(hits[0].endIndex).toBe(7);
    expect(hits[0].entry.targetTerm).toBe("واجهة برمجة");
  });

  it("is case-insensitive", () => {
    const hits = matchTerms("The api is fast", [entry("API", "واجهة برمجة")]);
    expect(hits).toHaveLength(1);
  });

  it("uses word boundaries (no partial matches)", () => {
    const text = "APIs are not the same as API";
    const hits = matchTerms(text, [entry("API", "واجهة برمجة")]);
    expect(hits).toHaveLength(1);
    expect(text.slice(hits[0].startIndex, hits[0].endIndex)).toBe("API");
    expect(hits[0].startIndex).toBe(text.lastIndexOf("API"));
  });

  it("prefers longest match (no overlap)", () => {
    const entries = [entry("machine learning", "تعلم الآلة"), entry("machine", "آلة")];
    const hits = matchTerms("machine learning is great", entries);
    expect(hits).toHaveLength(1);
    expect(hits[0].entry.sourceTerm).toBe("machine learning");
  });

  it("returns multiple non-overlapping hits sorted by startIndex", () => {
    const entries = [entry("API", "واجهة برمجة"), entry("model", "نموذج")];
    const hits = matchTerms("The API and model are ready", entries);
    expect(hits).toHaveLength(2);
    expect(hits[0].startIndex).toBeLessThan(hits[1].startIndex);
  });

  it("returns empty array for no matches", () => {
    const hits = matchTerms("Hello world", [entry("API", "واجهة برمجة")]);
    expect(hits).toHaveLength(0);
  });

  it("handles overlapping terms: 'API' and 'API key'", () => {
    const entries = [entry("API", "واجهة برمجة"), entry("API key", "مفتاح واجهة برمجة")];
    const hits = matchTerms("Use the API key to call the API", entries);
    expect(hits).toHaveLength(2);
    // "API key" should match as the longer term first
    expect(hits[0].entry.sourceTerm).toBe("API key");
    // Standalone "API" at the end
    expect(hits[1].entry.sourceTerm).toBe("API");
  });

  it("handles overlapping terms where shorter is substring of longer", () => {
    const entries = [entry("cloud", "سحابة"), entry("cloud computing", "الحوسبة السحابية")];
    const hits = matchTerms("cloud computing and cloud storage", entries);
    expect(hits).toHaveLength(2);
    expect(hits[0].entry.sourceTerm).toBe("cloud computing");
    expect(hits[1].entry.sourceTerm).toBe("cloud");
  });

  it("matches Arabic source terms", () => {
    const hits = matchTerms("أنا أحب الذكاء الاصطناعي كثيرا", [entry("الذكاء الاصطناعي", "artificial intelligence")]);
    expect(hits).toHaveLength(1);
    expect(hits[0].entry.sourceTerm).toBe("الذكاء الاصطناعي");
  });

  it("does not match Arabic term as substring of longer word", () => {
    // "كتاب" should not match inside "كتابة"
    const hits = matchTerms("كتابة جميلة", [entry("كتاب", "book")]);
    expect(hits).toHaveLength(0);
  });

  it("matches CJK source terms when exact string", () => {
    const hits = matchTerms("机器学习", [entry("机器学习", "machine learning")]);
    expect(hits).toHaveLength(1);
    expect(hits[0].entry.sourceTerm).toBe("机器学习");
  });

  it("matches CJK source terms delimited by punctuation", () => {
    const hits = matchTerms("我喜欢「机器学习」技术", [entry("机器学习", "machine learning")]);
    expect(hits).toHaveLength(1);
  });

  it("matches CJK source terms delimited by comma", () => {
    const hits = matchTerms("机器学习，很好", [entry("机器学习", "machine learning")]);
    expect(hits).toHaveLength(1);
  });

  it("matches CJK term embedded in running text (no word spaces)", () => {
    const text = "我喜欢机器学习技术";
    const hits = matchTerms(text, [entry("机器学习", "machine learning")]);
    expect(hits).toHaveLength(1);
    expect(text.slice(hits[0].startIndex, hits[0].endIndex)).toBe("机器学习");
  });

  it("matches Japanese kana/kanji term followed by a particle", () => {
    const text = "東京タワーに行きました";
    const hits = matchTerms(text, [entry("東京タワー", "Tokyo Tower")]);
    expect(hits).toHaveLength(1);
    expect(text.slice(hits[0].startIndex, hits[0].endIndex)).toBe("東京タワー");
  });

  it("matches a katakana term inside a sentence", () => {
    const hits = matchTerms("新しいコンピューターを買った", [entry("コンピューター", "computer")]);
    expect(hits).toHaveLength(1);
  });

  it("matches a Thai term without word spaces", () => {
    const hits = matchTerms("ฉันชอบปัญญาประดิษฐ์มาก", [entry("ปัญญาประดิษฐ์", "artificial intelligence")]);
    expect(hits).toHaveLength(1);
  });

  it("matches a Latin term written directly against Japanese text", () => {
    const text = "このAPIキーを使う";
    const hits = matchTerms(text, [entry("API", "API")]);
    expect(hits).toHaveLength(1);
    expect(text.slice(hits[0].startIndex, hits[0].endIndex)).toBe("API");
  });

  it("does not match an accented-Latin prefix of a longer word", () => {
    // \b is ASCII-only: \bcaf\b used to match inside "café"
    expect(matchTerms("un café noir", [entry("caf", "x")])).toHaveLength(0);
  });

  it("matches accented Latin terms as whole words", () => {
    const text = "Un café, s'il vous plaît";
    const hits = matchTerms(text, [entry("café", "coffee")]);
    expect(hits).toHaveLength(1);
    expect(text.slice(hits[0].startIndex, hits[0].endIndex)).toBe("café");
    expect(matchTerms("cafés", [entry("café", "coffee")])).toHaveLength(0);
  });

  it("does not split a word on a combining mark", () => {
    // "cafe" + U+0301 (decomposed é): "cafe" must not match the first four code units
    expect(matchTerms("cafe\u0301 noir", [entry("cafe", "x")])).toHaveLength(0);
  });

  it("matches Russian (Cyrillic) terms as whole words", () => {
    const text = "Этот компьютер быстрый";
    const hits = matchTerms(text, [entry("компьютер", "computer")]);
    expect(hits).toHaveLength(1);
    expect(text.slice(hits[0].startIndex, hits[0].endIndex)).toBe("компьютер");
    expect(matchTerms("компьютеры", [entry("компьютер", "computer")])).toHaveLength(0);
  });

  it("is case-insensitive for Cyrillic", () => {
    expect(matchTerms("Компьютер работает", [entry("компьютер", "computer")])).toHaveLength(1);
  });

  it("does not match an Arabic term behind an attached prefix (whole-word only)", () => {
    // Documented decision: ال / و / ب clitics are not stripped; add الكتاب as its own entry.
    expect(matchTerms("قرأت الكتاب", [entry("كتاب", "book")])).toHaveLength(0);
    expect(matchTerms("قرأت كتاب جميل", [entry("كتاب", "book")])).toHaveLength(1);
  });

  it("treats a trailing harakat mark as part of the word", () => {
    // Combining marks (\p{M}) never form a boundary, so the hit can't end mid-grapheme
    expect(matchTerms("هذا كتابٌ", [entry("كتاب", "book")])).toHaveLength(0);
  });

  it("treats ZWNJ/ZWJ as part of a word (Persian کتاب‌ها is one word)", () => {
    expect(matchTerms("این کتاب\u200Cها خوب است", [entry("کتاب", "book")])).toHaveLength(0);
    expect(matchTerms("این کتاب خوب است", [entry("کتاب", "book")])).toHaveLength(1);
    expect(matchTerms("x\u200Dcafé", [entry("café", "coffee")])).toHaveLength(0);
  });

  it("still finds a valid occurrence that overlaps a rejected one", () => {
    // "xa-a" is rejected (preceded by x); the occurrence starting at the second "a" is valid
    const text = "xa-a-a";
    const hits = matchTerms(text, [entry("a-a", "y")]);
    expect(hits.map((h) => [h.startIndex, h.endIndex])).toEqual([[3, 6]]);
  });

  it("checks boundaries by code point around astral characters", () => {
    // U+1D400 MATHEMATICAL BOLD CAPITAL A is a letter (surrogate pair in UTF-16)
    expect(matchTerms("\u{1D400}API", [entry("API", "x")])).toHaveLength(0);
    expect(matchTerms("😀API😀", [entry("API", "x")])).toHaveLength(1);
  });

  it("matches 500 entries against ~10 KB of text quickly (perf regression)", () => {
    const words = ["alpha", "bravo", "charlie", "delta", "café", "компьютер", "كتاب", "机器学习", "東京タワー"];
    const entries = Array.from({ length: 500 }, (_, i) => entry(`${words[i % words.length]}${i}`, `t${i}`));
    entries.push(...words.map((w) => entry(w, `t-${w}`)));
    let text = "";
    while (text.length < 10_000) text += `${words.join(" ")} lorem ipsum ${text.length} `;
    // CPU time, not wall time, so a busy machine doesn't fail this.
    const start = process.cpuUsage();
    const hits = matchTerms(text, entries);
    const { user, system } = process.cpuUsage(start);
    expect(hits.length).toBeGreaterThan(0);
    expect((user + system) / 1000).toBeLessThan(200);
  });

  it("escapes regex metacharacters in terms", () => {
    const entries = [entry("C++", "x"), entry("Node.js", "y"), entry("(beta)", "z"), entry("a|b", "w")];
    const text = "C++ and Node.js (beta) a|b";
    const hits = matchTerms(text, entries);
    expect(hits.map((h) => text.slice(h.startIndex, h.endIndex))).toEqual(["C++", "Node.js", "(beta)", "a|b"]);
    expect(matchTerms("NodeXjs", [entry("Node.js", "y")])).toHaveLength(0);
    expect(matchTerms("ab", [entry("a|b", "w")])).toHaveLength(0);
  });
});

describe("GlossaryStore", () => {
  let dbPath: string;
  let store: GlossaryStore;

  beforeEach(() => {
    dbPath = join(tmpdir(), `tl-glossary-${Date.now()}.db`);
    store = new GlossaryStore(dbPath);
  });

  afterEach(() => {
    store.close();
    rmSync(dbPath, { force: true });
  });

  it("stores a term's forms, trimmed and deduplicated, and updates them on a duplicate add", () => {
    const base = { sourceTerm: "deploy", targetTerm: "bereitstellen", sourceLang: "en", targetLang: "de" };
    const added = store.add({ ...base, forms: [" Bereitstellung ", "Bereitstellung", "", "…", "bereitstellen", "stellen … bereit"] });
    expect(added.forms).toEqual(["Bereitstellung", "stellen … bereit"]);
    expect(store.list()[0].forms).toEqual(["Bereitstellung", "stellen … bereit"]);
    expect(store.lookup("en", "de")[0].forms).toEqual(["Bereitstellung", "stellen … bereit"]);

    // Re-adding without forms keeps them (and returns them); with forms replaces them.
    expect(store.add(base)).toEqual({ ...added });
    expect(store.list()[0].forms).toEqual(["Bereitstellung", "stellen … bereit"]);
    store.add({ ...base, forms: ["bereitgestellt"] });
    expect(store.list()).toHaveLength(1);
    expect(store.list()[0].forms).toEqual(["bereitgestellt"]);

    const plain = store.add({ sourceTerm: "branch", targetTerm: "Zweig", sourceLang: "en", targetLang: "de", forms: [] });
    expect(plain.forms).toBeUndefined();
    expect(store.list().find((e) => e.sourceTerm === "branch")!.forms).toBeUndefined();
  });

  it("collapses a split form with one part and ignores a corrupt stored value", () => {
    const base = { sourceTerm: "deploy", targetTerm: "bereitstellen", sourceLang: "en", targetLang: "de" };
    expect(store.add({ ...base, forms: ["Bereitstellung …", "... bereitgestellt"] }).forms).toEqual(["Bereitstellung", "bereitgestellt"]);
    store.close();
    const db = new Database(dbPath);
    db.run(`UPDATE glossary SET forms = 'not json'`);
    db.close();
    store = new GlossaryStore(dbPath);
    expect(store.lookup("en", "de")[0].forms).toBeUndefined();
    const db2 = new Database(dbPath);
    db2.run(`UPDATE glossary SET forms = '"x"'`);
    db2.close();
    expect(store.list()[0].forms).toBeUndefined();
  });

  it("adds the forms column to a database from before term forms", () => {
    store.close();
    rmSync(dbPath, { force: true });
    const old = new Database(dbPath);
    old.exec(`CREATE TABLE glossary (id TEXT PRIMARY KEY, source_term TEXT NOT NULL, target_term TEXT NOT NULL, source_lang TEXT NOT NULL,
      target_lang TEXT NOT NULL, domain TEXT, note TEXT, UNIQUE(source_term, target_term, source_lang, target_lang))`);
    old.run(`INSERT INTO glossary VALUES ('old', 'branch', 'Zweig', 'en', 'de', NULL, NULL)`);
    old.close();

    store = new GlossaryStore(dbPath);
    expect(store.list()).toEqual([{ id: "old", sourceTerm: "branch", targetTerm: "Zweig", sourceLang: "en", targetLang: "de", domain: undefined, note: undefined }]);
    store.add({ sourceTerm: "branch", targetTerm: "Zweig", sourceLang: "en", targetLang: "de", forms: ["Zweige"] });
    expect(store.list()[0].forms).toEqual(["Zweige"]);
  });

  it("addMany counts imported, updated and skipped entries", () => {
    const deploy = { sourceTerm: "deploy", targetTerm: "bereitstellen", sourceLang: "en", targetLang: "de" };
    const branch = { sourceTerm: "branch", targetTerm: "Zweig", sourceLang: "en", targetLang: "de" };
    expect(store.addMany([])).toEqual({ imported: 0, updated: 0, skipped: 0 });
    expect(store.addMany([deploy, { ...branch, forms: ["Zweige"] }])).toEqual({ imported: 2, updated: 0, skipped: 0 });
    expect(store.addMany([deploy, branch])).toEqual({ imported: 0, updated: 0, skipped: 2 });

    // New, repeated within the batch, a duplicate with forms, and one whose only form is the target itself.
    const commit = { sourceTerm: "commit", targetTerm: "Commit", sourceLang: "en", targetLang: "de" };
    expect(
      store.addMany([commit, commit, { ...deploy, forms: ["Bereitstellung"] }, { ...branch, forms: ["Zweig"] }]),
    ).toEqual({ imported: 1, updated: 1, skipped: 2 });
    expect(store.list().map((e) => [e.sourceTerm, e.forms])).toEqual([
      ["branch", ["Zweige"]],
      ["commit", undefined],
      ["deploy", ["Bereitstellung"]],
    ]);
  });

  it("adds and lists entries", () => {
    store.add({ sourceTerm: "API", targetTerm: "واجهة برمجة", sourceLang: "en", targetLang: "ar" });
    const entries = store.list("en", "ar");
    expect(entries).toHaveLength(1);
    expect(entries[0].sourceTerm).toBe("API");
    expect(entries[0].targetTerm).toBe("واجهة برمجة");
  });

  it("waits for a write lock held by another process instead of failing", async () => {
    // add() is synchronous, so the lock holder must be a separate process.
    const script = `
      import { Database } from "bun:sqlite";
      const db = new Database(process.argv[1]);
      db.exec("BEGIN IMMEDIATE");
      console.log("locked");
      setTimeout(() => { db.exec("COMMIT"); db.close(); }, 300);
    `;
    const proc = Bun.spawn([process.execPath, "-e", script, dbPath], { stdout: "pipe" });
    try {
      const reader = proc.stdout.getReader();
      await reader.read(); // child holds the lock
      reader.releaseLock();
      store.add({ sourceTerm: "cache", targetTerm: "ذاكرة", sourceLang: "en", targetLang: "ar" });
    } finally {
      await proc.exited;
    }
    expect(store.list("en", "ar")).toHaveLength(1);
  });

  it("rejects empty or whitespace-only terms", () => {
    expect(() => store.add({ sourceTerm: "", targetTerm: "x", sourceLang: "en", targetLang: "ar" })).toThrow(/non-empty/);
    expect(() => store.add({ sourceTerm: "x", targetTerm: "  ", sourceLang: "en", targetLang: "ar" })).toThrow(/non-empty/);
    expect(store.list()).toHaveLength(0);
  });

  it("removes entry by id", () => {
    const entry = store.add({ sourceTerm: "API", targetTerm: "واجهة برمجة", sourceLang: "en", targetLang: "ar" });
    expect(store.remove(entry.id)).toBe(true);
    expect(store.list()).toHaveLength(0);
  });

  it("returns false when removing nonexistent id", () => {
    expect(store.remove("nonexistent-id")).toBe(false);
  });

  describe("removeByIdOrPrefix", () => {
    // Insert entries with chosen ids; add() always assigns a random UUID.
    function seed(...ids: string[]): void {
      const db = new Database(dbPath);
      for (const id of ids) {
        db.run(`INSERT INTO glossary (id, source_term, target_term, source_lang, target_lang) VALUES (?, ?, ?, 'en', 'ar')`, [id, `term-${id}`, "x"]);
      }
      db.close();
    }

    it("removes the single entry matching a prefix and returns its id", () => {
      seed("abc12345", "def67890");
      expect(store.removeByIdOrPrefix("abc")).toBe("abc12345");
      expect(store.list().map((e) => e.id)).toEqual(["def67890"]);
    });

    it("prefers an exact id over longer ids it prefixes", () => {
      seed("abc", "abc12345");
      expect(store.removeByIdOrPrefix("abc")).toBe("abc");
      expect(store.list().map((e) => e.id)).toEqual(["abc12345"]);
    });

    it("refuses an ambiguous prefix, lists the candidates and removes nothing", () => {
      seed("abc12345", "abc67890", "def00000");
      let err: any;
      try { store.removeByIdOrPrefix("abc"); } catch (e) { err = e; }
      expect(err?.tag).toBe("INVALID_INPUT");
      expect(err.message).toContain("abc12345");
      expect(err.message).toContain("abc67890");
      expect(err.hint).toMatch(/more characters/);
      expect(store.list()).toHaveLength(3);
    });

    it("throws INVALID_INPUT when nothing matches, including an empty prefix", () => {
      seed("abc12345");
      expect(() => store.removeByIdOrPrefix("zzz")).toThrow(expect.objectContaining({ tag: "INVALID_INPUT" }));
      expect(() => store.removeByIdOrPrefix("")).toThrow(expect.objectContaining({ tag: "INVALID_INPUT" }));
      expect(store.list()).toHaveLength(1);
    });

    it("treats LIKE wildcards in the prefix literally", () => {
      seed("abc12345");
      expect(() => store.removeByIdOrPrefix("%")).toThrow(expect.objectContaining({ tag: "INVALID_INPUT" }));
      expect(() => store.removeByIdOrPrefix("ab_")).toThrow(expect.objectContaining({ tag: "INVALID_INPUT" }));
    });
  });

  it("filters list by sourceLang and targetLang", () => {
    store.add({ sourceTerm: "API", targetTerm: "واجهة برمجة", sourceLang: "en", targetLang: "ar" });
    store.add({ sourceTerm: "model", targetTerm: "modèle", sourceLang: "en", targetLang: "fr" });
    expect(store.list("en", "ar")).toHaveLength(1);
    expect(store.list("en", "fr")).toHaveLength(1);
    expect(store.list()).toHaveLength(2);
  });

  it("lookup falls back from a regional tag to the base language", () => {
    store.add({ sourceTerm: "API", targetTerm: "interface", sourceLang: "en", targetLang: "fr" });
    expect(store.lookup("en-US", "fr")).toHaveLength(1);
    expect(store.lookup("en", "fr-CA")).toHaveLength(1);
    expect(store.lookup("en-GB", "fr-FR")).toHaveLength(1);
  });

  it("lookup does not widen a base query to regional entries", () => {
    store.add({ sourceTerm: "API", targetTerm: "interface", sourceLang: "en-US", targetLang: "fr" });
    expect(store.lookup("en", "fr")).toHaveLength(0);
    expect(store.lookup("en-GB", "fr")).toHaveLength(0);
    expect(store.lookup("en-US", "fr")).toHaveLength(1);
  });

  it("lookup is case-insensitive on language tags", () => {
    store.add({ sourceTerm: "API", targetTerm: "interface", sourceLang: "en-US", targetLang: "FR" });
    expect(store.lookup("en-us", "fr")).toHaveLength(1);
    expect(store.lookup("EN-US", "fr-ca")).toHaveLength(1);
  });

  it("lookup walks multi-subtag tags down to the base (zh-Hant-TW → zh-Hant → zh)", () => {
    store.add({ sourceTerm: "model", targetTerm: "模型", sourceLang: "en", targetLang: "zh" });
    store.add({ sourceTerm: "software", targetTerm: "軟體", sourceLang: "en", targetLang: "zh-Hant" });
    const terms = store.lookup("en", "zh-Hant-TW").map((e) => e.targetTerm).sort();
    expect(terms).toEqual(["模型", "軟體"]);
  });

  it("lookup prefers the most specific entry for the same source term", () => {
    store.add({ sourceTerm: "color", targetTerm: "couleur", sourceLang: "en", targetLang: "fr" });
    store.add({ sourceTerm: "color", targetTerm: "teinte", sourceLang: "en-US", targetLang: "fr" });
    store.add({ sourceTerm: "truck", targetTerm: "camion", sourceLang: "en", targetLang: "fr" });
    const entries = store.lookup("en-US", "fr");
    expect(entries.map((e) => `${e.sourceTerm}=${e.targetTerm}`).sort()).toEqual(["color=teinte", "truck=camion"]);
    // Base query still sees only the base entry
    expect(store.lookup("en", "fr").map((e) => e.targetTerm).sort()).toEqual(["camion", "couleur"]);
  });

  it("lookup prefers a target-region entry over a base-target entry", () => {
    store.add({ sourceTerm: "email", targetTerm: "e-mail", sourceLang: "en", targetLang: "fr" });
    store.add({ sourceTerm: "email", targetTerm: "courriel", sourceLang: "en", targetLang: "fr-CA" });
    expect(store.lookup("en", "fr-CA").map((e) => e.targetTerm)).toEqual(["courriel"]);
    expect(store.lookup("en", "fr-FR").map((e) => e.targetTerm)).toEqual(["e-mail"]);
  });

  it("lookup precedence ignores source-term case (matching is case-insensitive)", () => {
    // "Email" sorts before "email" in SQL; the more specific en-US entry must still win
    store.add({ sourceTerm: "email", targetTerm: "courriel", sourceLang: "en-US", targetLang: "fr" });
    store.add({ sourceTerm: "Email", targetTerm: "mél", sourceLang: "en", targetLang: "fr" });
    expect(store.lookup("en-US", "fr").map((e) => e.targetTerm)).toEqual(["courriel"]);
    const hits = store.findMatches("Send an email", "en-US", "fr");
    expect(hits.map((h) => h.entry.targetTerm)).toEqual(["courriel"]);
  });

  it("lookup breaks specificity ties by target first, then source", () => {
    store.add({ sourceTerm: "email", targetTerm: "e-mail", sourceLang: "en-US", targetLang: "fr" });
    store.add({ sourceTerm: "email", targetTerm: "courriel", sourceLang: "en", targetLang: "fr-CA" });
    expect(store.lookup("en-US", "fr-CA").map((e) => e.targetTerm)).toEqual(["courriel"]);
    // Insertion order must not matter
    store.close();
    rmSync(dbPath, { force: true });
    store = new GlossaryStore(dbPath);
    store.add({ sourceTerm: "email", targetTerm: "courriel", sourceLang: "en", targetLang: "fr-CA" });
    store.add({ sourceTerm: "email", targetTerm: "e-mail", sourceLang: "en-US", targetLang: "fr" });
    expect(store.lookup("en-US", "fr-CA").map((e) => e.targetTerm)).toEqual(["courriel"]);
  });

  it("lookup with an auto source sees entries of any source language", () => {
    store.add({ sourceTerm: "cache", targetTerm: "ذاكرة", sourceLang: "en", targetLang: "ar" });
    store.add({ sourceTerm: "fichier", targetTerm: "ملف", sourceLang: "fr", targetLang: "ar" });
    store.add({ sourceTerm: "cache", targetTerm: "Cache", sourceLang: "en", targetLang: "de" });
    expect(store.lookup("auto", "ar").map((e) => e.targetTerm).sort()).toEqual(["ذاكرة", "ملف"]);
    const hits = store.findMatches("clear the cache", "auto", "ar");
    expect(hits.map((h) => h.entry.targetTerm)).toEqual(["ذاكرة"]);
  });

  it("lookup with an auto source keeps target fallback and specificity", () => {
    store.add({ sourceTerm: "email", targetTerm: "e-mail", sourceLang: "en", targetLang: "fr" });
    store.add({ sourceTerm: "email", targetTerm: "courriel", sourceLang: "en", targetLang: "fr-CA" });
    expect(store.lookup("auto", "fr-CA").map((e) => e.targetTerm)).toEqual(["courriel"]);
    expect(store.lookup("auto", "fr-FR").map((e) => e.targetTerm)).toEqual(["e-mail"]);
    expect(store.lookup("auto", "fr").map((e) => e.targetTerm)).toEqual(["e-mail"]);
  });

  it("lookup with an auto source breaks cross-language ties by source tag, alphabetically", () => {
    store.add({ sourceTerm: "chat", targetTerm: "Katze", sourceLang: "fr", targetLang: "de" });
    store.add({ sourceTerm: "Chat", targetTerm: "Chat", sourceLang: "en", targetLang: "de" });
    expect(store.lookup("auto", "de").map((e) => e.targetTerm)).toEqual(["Chat"]);
    // Insertion order must not matter
    store.close();
    rmSync(dbPath, { force: true });
    store = new GlossaryStore(dbPath);
    store.add({ sourceTerm: "Chat", targetTerm: "Chat", sourceLang: "en", targetLang: "de" });
    store.add({ sourceTerm: "chat", targetTerm: "Katze", sourceLang: "fr", targetLang: "de" });
    expect(store.lookup("auto", "de").map((e) => e.targetTerm)).toEqual(["Chat"]);
  });

  it("list stays an exact match on auto", () => {
    store.add({ sourceTerm: "cache", targetTerm: "ذاكرة", sourceLang: "en", targetLang: "ar" });
    expect(store.list("auto", "ar")).toHaveLength(0);
  });

  it("findMatches uses language fallback", () => {
    store.add({ sourceTerm: "API", targetTerm: "interface", sourceLang: "en", targetLang: "fr" });
    expect(store.findMatches("The API is ready", "en-US", "fr-CA")).toHaveLength(1);
  });

  it("findMatches delegates to matchTerms", () => {
    store.add({ sourceTerm: "API", targetTerm: "واجهة برمجة", sourceLang: "en", targetLang: "ar" });
    const hits = store.findMatches("The API is ready", "en", "ar");
    expect(hits).toHaveLength(1);
    expect(hits[0].entry.targetTerm).toBe("واجهة برمجة");
  });
});
