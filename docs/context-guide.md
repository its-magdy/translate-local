# Context Guide

The context system indexes local files and retrieves relevant passages to include in translation prompts. This improves consistency when translating domain-specific content that has existing reference material.

## How It Works

1. You register one or more directories as context sources
2. `tl` walks the directory, reads supported files, and builds a TF-IDF index in SQLite (unit-length term weights per file)
3. When translating, the pipeline tokenizes your source text and queries the index
4. The top-scoring snippets are included in the adapter prompt as reference material (each wrapped in `<reference>` tags, placed before the translate instruction so the model uses them without translating them)

The model uses these snippets to match tone, terminology, and style from your reference material.

## Supported File Types

`.txt`, `.md`, `.mdx`, `.rst`

Subdirectories are walked recursively. Symlinks to directories are not followed.

## CLI Usage

### Add a context source

```bash
tl context add ~/docs/legal-corpus
tl context add ~/projects/myapp/docs
```

The directory is indexed immediately on `add`. A relative path is resolved against the current directory and stored absolute, so `tl context index` reads the same folder from anywhere, and `./docs`, `docs` and the absolute path are one source. So are a folder and a symlink to it: adding the second spelling replaces the first, and `tl context list` shows the one added last. If an older release stored a folder under both, add it again to merge them. Sources added before 0.5.18 keep the path as it was typed: `tl context index` resolves it against the current directory, and adding the same folder again creates a second, absolute source. Remove the old one (`tl context remove`, from the directory it was added in) and add it again. File content is stored (first 500 characters per file) along with TF-IDF scores for each file's top terms (300, plus one per Chinese/Japanese/Korean bigram, up to 1,000).

Subfolders that can't be read (for example, permission denied) are skipped with a warning, and the rest is indexed. If the folder itself can't be read, nothing is added, and re-adding an existing path that fails keeps the previous index. `tl context index` skips unreadable subfolders the same way.

### List context sources

```bash
tl context list
tl context list --json
```

Output includes path, number of indexed files, and when the source was last indexed.

### Re-index

```bash
tl context index
```

Run this after adding, removing, or editing files in a registered directory. The index is rebuilt from scratch for all sources.

### Remove a context source

```bash
tl context remove ~/docs/legal-corpus
```

Removes the source and all its indexed data from the database. Any spelling of the folder works (relative, absolute, or through a symlink), even after the folder is deleted. If a symlink itself was deleted, use the path shown by `tl context list`.

## How Snippets Feed Into Translation

Single-string `tl translate`, the TUI and file mode all call `ContextStore.retrieve(sourceText, context.maxSnippets, context.minRelevance)`, which:

1. Tokenizes the source text (see [Tokenization](#tokenization))
2. Scores each indexed file by its [relevance](#relevance-score) to those tokens, a number from 0 to 1
3. Drops files scoring below `minRelevance`, then returns the best `maxSnippets`

The retrieved snippets are passed to the adapter as `contextSnippets` in `TranslationRequest`.

## Relevance score

The score is the **cosine similarity** between the query and the file, so it always falls between 0 and 1:

- **File side** (computed at index time): each term's weight is `(1 + ln tf) × idf`, with scikit-learn's smoothed idf, `ln((1 + N) / (1 + df)) + 1`. The smoothing means idf is never 0, so a source containing a single file still scores. The file's top terms (300 plus one per CJK bigram, up to 1,000; see [Index size](#index-size)) are kept and scaled to a unit-length vector.
- **Query side**: each unique query term counts once. The score is the sum of the matched file weights divided by √(number of query terms). It's 1 when the query consists of exactly the file's terms, all equally weighted, and 0 when nothing matches.
- Stopwords are removed first: the Snowball lists for English, French, German, Spanish, Italian, Portuguese and Russian, plus common Arabic particles. In a one-file source idf can't separate "the" or "vous" from real terms.

### Choosing `minRelevance`

The default, **0.09**, comes from measuring related and unrelated queries. Each reference document is a one-file source (the hardest case, because idf can't help), and this repo's own long English docs serve as a multi-file source. The unrelated column shows the score of the best-matching file of any kind.

| Reference | Related queries | Unrelated queries |
|---|---|---|
| English style guide (~200 words) | 0.21, **0.06**, 0.21, 0.26, 0.25, 0.23 | 0, 0, 0, 0, 0, 0 |
| French style guide | 0.17, **0.05**, 0.24, 0.27, 0.31, 0.26 | 0, 0, 0, 0, 0, 0 |
| German style guide | 0.19, **0.07**, 0.24, 0.30, 0.25, 0.27 | 0, 0, 0, 0, 0, 0 |
| Spanish style guide | 0.22, **0.06**, 0.29, 0.32, 0.32, 0.31 | 0.09\*, 0, 0, 0, 0, 0 |
| Arabic medical glossary (~200 words) | 0.23, 0.13, 0.10, 0.30, 0.18 | 0, 0, 0, 0 (0.08 in a mixed source†), 0 |
| Chinese ML glossary (~400 chars) | 0.17, 0.13, 0.22, 0.13, 0.17 | 0, 0, 0, 0, 0 |
| repo `docs/` (long English files) | 0.16, 0.15, 0.13, 0.22, **0.08**, **0.07** | 0.06, 0.02, 0.04, 0.05, 0.07, 0 |

- \* `Se ha cerrado su sesión porque estaba inactivo` ("you were signed out because you were inactive") against a guide that prescribes «cerrar sesión», so arguably related.
- † Shares the word "today" with an Arabic news file.

The unrelated queries include strings built from function words, such as `You have been logged out because you were inactive` and `Nous n'avons pas trouvé ce que vous cherchiez`. Before the multilingual stopword lists, those scored up to 0.22 against a one-file guide. They now score 0.

**What 0.09 does.** Every unrelated query scores ≤ 0.09, mostly 0. Most related queries score 0.13–0.32. The weak related ones fall below the default and get no context:
- The bold values in the table, around 0.05–0.08.
- `Your invoice is ready` and its translations share one content word with a ~200-word guide.
- In the repo docs, `Unload the model from VRAM` and `Placeholder mismatch after translation` each share one or two words with a long file.

Lower `minRelevance` (for example to 0.05) to get looser context, or raise it toward 0.15–0.2 to use only close matches.

**Limitations.**
- Stopword lists exist only for English, French, German, Spanish, Italian, Portuguese, Russian and Arabic. In other languages (Dutch, Polish, Turkish, …), function words can still produce matches with a one-file source, and those can clear 0.09. Raise `minRelevance` if you see irrelevant context there.
- Scores fall as a file's vocabulary grows, so a short query against a long file scores lower than the same query against a focused one.

## Tokenization

Indexing and retrieval share one Unicode-aware tokenizer, so it works for any script:

1. **Normalize**: NFKC (folds full-width / compatibility forms, e.g. `ＡＢＣ` → `ABC`), then locale-insensitive lowercase, then strip marks that are optional in normal writing: Arabic tashkeel and tatweel (`مُحَمَّد` → `محمد`) and Hebrew niqqud (`שָׁלוֹם` → `שלום`). Arabic hamza-on-alef forms fold to bare alef (`أ إ آ` → `ا`), and Arabic-Indic / Persian digits become ASCII (`٢٠٢٤` → `2024`).
2. **Chinese / Japanese / Korean** (Han, Hiragana, Katakana, Hangul runs): overlapping character bigrams — `机器学习` → `机器`, `器学`, `学习`. A run of a single character is kept as a unigram. This is the standard CJK approach in search engines (e.g. Lucene's `CJKAnalyzer`): it needs no dictionary and matches identically whether the phrase appears in a short query or a long document.
3. **Everything else** (Latin, Cyrillic, Arabic, Hebrew, Greek, Devanagari, Thai, …): words from `Intl.Segmenter` (`granularity: "word"`, Unicode UAX #29 boundaries; Thai/Lao/Khmer/Myanmar are dictionary-segmented). Words shorter than 3 characters are dropped to skip most function words (`is`, `of`, `في`, `на`), along with stopwords: the Snowball lists for en/fr/de/es/it/pt/ru (`the`, `have`, `vous`, `nicht`, `para`, …) and common Arabic particles (`الى`, `على`, `هذا`, …). All lists apply to every text, since the language isn't known at index time, so a few words that are stopwords in one language and content words in another (German `die`, Italian `come`, Spanish `con`) are dropped everywhere.

### Upgrading from older versions

Indexed terms are stored in the context database, and each source records the index version it was built with. When a new release changes tokenization or scoring, the first command that opens the database rebuilds every out-of-date source. That command takes about as long as `tl context index` (it scales with corpus size: about 2–5 s for 1,000 Markdown files / 12 MB on a laptop) and runs once.

- The rebuild runs in a single transaction. If several `tl` processes start at once, the others wait for it to finish (up to 30 s) instead of failing, and a crash partway through leaves the previous index intact.
- A source that can't be re-indexed (missing or unreadable folder, unmounted drive, any other file error) keeps its previous index and is retried on a later open, without blocking the command. Checking for that is read-only, so a missing folder doesn't make every command take a write lock. Use `tl context remove` if the folder is gone for good. Unreadable subfolders are skipped, as with `tl context add`.
- A read-only database is not migrated. It keeps serving its previous index.
- **The upgrade is one-way.** Older releases (0.4.2 and earlier) can't read a migrated database: every `tl translate` fails with `no such column: source_id`. To go back to an older release, delete the context database (`~/.config/tl/context.db` by default) and run `tl context add` again for each source. `tl context list --json` on the new version prints the paths.

## Configuration

```jsonc
{
  "context": {
    "dbPath": "~/.config/tl/context.db",  // SQLite database location
    "maxSnippets": 3,                       // Max snippets per translation (and per key in file mode)
    "minRelevance": 0.09                    // Min relevance score, 0–1 (see "Choosing minRelevance")
  }
}
```

## Context in file mode

`tl translate --file <path>` retrieves context per leaf, with the source value as the query. Each translated key gets its own snippets: up to `maxSnippets`, ranked by relevance, keeping only those scoring at least `minRelevance`. This is the same filter single-string mode uses.

The tokenizer is Unicode-aware (see [Tokenization](#tokenization)), so Arabic, Cyrillic, CJK, and Thai source values retrieve context too. Values made only of words shorter than 3 characters (outside CJK) still yield no context — translation proceeds without it.

## Performance Notes

- Indexing is synchronous and happens in a single transaction per source
- Large corpora (thousands of files) take a few seconds on first `add` or `index`
- Only each file's top 300–1,000 terms are stored, and a term lookup is a primary-key seek (see [Index size](#index-size))
- The context database (`~/.config/tl/context.db`) grows with your corpus. Removing a source frees its space for reuse but doesn't shrink the file; to reclaim disk space, delete the file and add your sources again

### Index size

**Layout.** Each file gets an integer id in `context_docs`. `context_terms` stores `(term, doc_id, weight)` as a `WITHOUT ROWID` table keyed on `(term, doc_id)`, so looking up a query term is a seek on the primary key, and the source id and file path aren't repeated on every term row.

**How many terms are kept.** CJK text is indexed as character bigrams, so a Chinese document has about as many distinct terms as characters. Each file keeps its top **300 terms plus one per distinct CJK bigram, up to 1,000**:
- English recall stopped improving at 300 (first table below).
- A Chinese document keeps every term up to about 1,000–1,500 characters. (The original cap of 100 left only the first ~100 characters searchable.)

Measured on 1,000 real English Markdown files (12 MB) and 300 Chinese documents of ~2,900 characters each. First, choosing a flat cap under the previous layout:

| Terms kept per file | English DB | Chinese DB | English tail recall@3 |
|---|---|---|---|
| 100 | 30 MB | 8 MB | 42/100 |
| 300 | 67 MB | 23 MB | 50/100 |
| 1,000 | 93 MB | 76 MB | 50/100 |
| unlimited | 97 MB | 118 MB | 50/100 |

Then the previous layout with a flat 1,000 against the current layout and cap, in two runs on a busy laptop:

| | English DB | English index | English query | Chinese DB | Chinese index | Chinese query | English tail recall@3 |
|---|---|---|---|---|---|---|---|
| previous (flat 1,000) | 93 MB | 2.5–8.0 s | 63–75 ms | 76 MB | 1.4–1.6 s | 42–47 ms | 50/100 |
| current | **7.2 MB** | 1.5–1.8 s | **0.6–0.8 ms** | **8.2 MB** | 0.9 s | **0.4–0.5 ms** | 50/100 |

"Tail recall" is how often a query built from a file's last sentence returns that file in the top 3.
- The previous layout's lookup index started with `source_id`, which retrieval doesn't filter on, so every query scanned the whole term table.
- Most of the previous size came from repeating the full file path on every term row, and again in the index.
- The Chinese documents are synthetic random text: in 91 of 100 queries the 3rd and 4th results tie, so recall there reflects tie order and isn't a quality measure.

## File Paths

| File | Default Location |
|------|-----------------|
| Context SQLite database | `~/.config/tl/context.db` |
