# CLI Reference

## Overview

```
tl [command] [options]
```

Running `tl` with no arguments launches the interactive TUI. Passing text directly is shorthand for `tl translate`, and flag-first invocations route there too:

```bash
tl "hello world" --from en --to ar
tl --to ar "hello world"
# both equivalent to:
tl translate "hello world" --from en --to ar
```

---

## Commands

### `tl translate <text>`

Translate a string, image, or JSON/YAML catalog file.

| Flag | Type | Default | Description |
|------|------|---------|-------------|
| `--from <lang>` | string | config `defaults.sourceLang` (`auto`) | Source language (BCP-47 tag, e.g. `en`, `fr`) or `auto` |
| `--to <lang>` | string | config `defaults.targetLang` (`ar`) | Target language (BCP-47 tag) |
| `--glossary <mode>` | `prefer\|strict` | config `glossary.mode` (`prefer`) | Glossary enforcement mode; overrides `glossary.mode` from the config. `prefer` retries a missed term twice and keeps the best attempt; `strict` retries up to `glossary.maxRetries` times, then fails (see [glossary-guide.md](glossary-guide.md#enforcement-modes)) |
| `--image <path>` | string | — | Path to an image file; extracts and translates the text in it |
| `--file <path>` | string | — | Path to a JSON or YAML catalog (see [File mode](#file-mode) below) |
| `--json` | flag | off | Output result as JSON |

The three input modes (`[text]`, `--image`, `--file`) are mutually exclusive. Without any of them, piped stdin is the text: trailing line breaks (such as `echo`'s) are dropped and inner ones kept. Give at least one argument when piping (`tl --to ar`, `tl translate`), because `tl` alone starts the TUI.

**Examples:**

```bash
tl "good morning" --from en --to ar
tl translate "bonjour" --from fr --to en --glossary strict
tl "hello" --to de --json
tl translate --image screenshot.png --to ar
tl translate --file en.json --to ar          # see File mode
echo "good morning" | tl --to ar
pbpaste | tl translate --to fr --json
```

**Output streams:** the translation is written to **stdout**; metadata (adapter,
timing, glossary coverage) goes to **stderr**. Token-by-token streaming happens
only when stdout is an interactive terminal — piped or redirected stdout
(`tl ... > out.txt`, `tl ... | grep`) receives exactly the final translation,
once, so pipes and `$(tl ...)` substitution are always safe. The
`Glossary: N% covered` line appears only when a glossary term matched the
input.

**Added end punctuation:** models like to end a translation with a full stop
even when the source has none — a habit that shows up on UI labels
(`Save changes` → `Enregistrer les modifications.`). When the source ends
without sentence-final punctuation, `tl` drops one trailing full stop
(`.`, `。`, `．`, `۔`, `।`) from the translation. It keeps the stop when the last
word is an abbreviation (`etc.`, `Bestell-Nr.`), a single letter (`z. B.`),
already contains a dot (`z.B.`), or is a glossary term that ends in one. The
source counts as punctuated even behind closing quotes, brackets, markdown
closers and placeholders (`**Saved.**`, `Read the __TLPH_0__docs.__TLPH_1__`).
Image translations are left alone.

**Placeholders:** `{name}`, `{{count}}` (with formatting, `{{n, number}}`),
`%{name}`, `%s`/`%d` and `%1$s` in the text are sent to the model as
placeholder tokens, as in file mode, so it can't translate them (`{user}` →
`{utilisateur}`), and come back as written. An answer that loses, adds or
translates one is retried, up to 3 attempts in all; if every attempt does,
the last one is printed with a `Placeholders: not all kept` warning on stderr
(`metadata.placeholderMismatch` in JSON). Markup (`<b>`), `@:linked` keys and
`$t(...)` stay ordinary text, since they also occur in prose; file mode
protects those too. Image translations are left alone.

**Ctrl+C:** interrupting a translation (`SIGINT`, or `SIGTERM`) cancels the
request, unloads the model (waiting at most 3 s) and exits `130` (`143` for
`SIGTERM`). A second Ctrl+C exits immediately. In file mode the keys finished
so far are written first and the rest are left for the next run (see
[Interrupting a run](file-translate-guide.md#atomic-write)).

**JSON output shape (string / image mode):**

```json
{
  "translated": "صباح الخير",
  "sourceLang": "en",
  "targetLang": "ar",
  "glossaryCoverage": 1,
  "missingTerms": [],
  "glossaryTerms": 0,
  "metadata": { "adapter": "translate-gemma-local", "durationMs": 420, "retries": 0 }
}
```

`glossaryTerms` is the number of distinct glossary terms found in the source; at
0 no term matched, so `glossaryCoverage` reads 1 without meaning anything.

`metadata` carries more fields when the corresponding pass ran. The first
four are described in the [glossary guide](glossary-guide.md):

| Field | Meaning |
|---|---|
| `repaired` | The [agreement repair](glossary-guide.md#agreement-repair) call changed the text and was kept. |
| `tagChecked` | An extra [tag check](glossary-guide.md#tag-check-a-term-tagged-around-the-wrong-word) call was made (also when it did not keep the word). |
| `keptWord` | The tag check kept the model's own word inside a term tag. |
| `tagDrift` | A term tag had drifted onto the words next to the term, so the result is the [drift check](glossary-guide.md#drift-check-a-term-tag-around-the-words-next-to-it)'s answer. |
| `placeholderMismatch` | Every attempt lost, added or translated a [placeholder](#tl-translate-text) of the text; the result is the last attempt. |

#### File mode

Translates a JSON or YAML i18n catalog. By default, only **missing**, **empty**, **null**, and **whitespace-only** target values are translated; existing translations are preserved — except keys whose **source value changed** since the last run, which are re-translated. Change detection uses one small lock file per target, `.tl/locks/<target path>.lock`, under the project root (the nearest ancestor of the target containing `.git`; otherwise the target's directory). It is updated on every non-dry-run and never written inside your locale directory. Commit `.tl/`. See [Lock files](file-translate-guide.md#lock-files-changed-source-detection).

| Flag | Type | Default | Description |
|------|------|---------|-------------|
| `--file <path>` | string | — | **Required** for file mode. Source catalog path. |
| `--out <path>` | string | inferred | Output path. If omitted, inferred by locale-token replacement (e.g. `en.json` → `ar.json`, `messages.en.yaml` → `messages.ar.yaml`, `locales/en/common.json` → `locales/ar/common.json`). |
| `--force` | flag | off | Re-translate every leaf, overwriting existing target values. |
| `--dry-run` | flag | off | Report what would be translated (including keys whose source changed, and with `--prune` the keys that would be removed); write nothing — neither target nor lock — and never contact the model. |
| `--prune` | flag | off | Remove keys and array elements present in the target but absent from the source. Prints `Pruned: N`. Target-only plural forms are kept (`cart_few` next to a source `cart_one`, `few:` inside a nested `{one, other}` map, v3 `item_0`…`item_5`). Refuses with `PRUNE_REFUSED` when it would remove more than half of the target, or when source and target share no top-level keys. |
| `--allow-large-prune` | flag | off | Confirm a `--prune` that the safety guard would refuse. |
| `--format <fmt>` | `auto\|json\|yaml\|raw-json\|raw-yaml` | `auto` | Format override. `raw-*` bypasses content-shape refusal — use at your own risk. |
| `--strict` | flag | off | Abort the run on first validation failure (e.g. placeholder mismatch). Default behavior is to record failed keys, fall back to source, and continue — exit code is non-zero (`2`) if any keys failed. The next missing-only run retries them. |
| `--translate-all` | flag | off | Bypass URL / email / semver / ALL-CAPS skip heuristics. |
| `--max-size <mb>` | number | `20` | Source file size cap. |

**Examples:**

```bash
# Sync mode — only translates missing/empty keys in ar.json
tl translate --file en.json --to ar

# Re-translate everything
tl translate --file en.json --to ar --force

# See what would change without writing
tl translate --file en.json --to ar --dry-run

# Also delete target keys that were removed from the source
tl translate --file en.json --to ar --prune

# Power-user: translate every leaf in an ARB file (may corrupt @key metadata)
tl translate --file en.arb --to ar --format raw-json --out ar.arb

# Strict mode: abort on first failure (default is to continue and report)
tl translate --file en.json --to ar --strict
```

**Supported formats:**

| Format | Status | Notes |
|---|---|---|
| Vanilla JSON (flat or nested) | ✅ supported | Default for `.json`. |
| Lingui minimal mode | ✅ supported | Treated as vanilla. |
| i18next with plural keys (`_one`, `_other`, …) | ✅ supported | Plural groups are regenerated for the target locale's CLDR categories (en→ar: `_zero` … `_other`; en→ja: `_other` only). See the [file translation guide](file-translate-guide.md#i18next-plurals). |
| YAML (Rails / Hugo / Symfony non-ICU) | ✅ supported | Default for `.yaml` / `.yml`. Comments, key order, and block scalar style preserved on round-trip. |
| Flutter ARB | ❌ refused | `@key` metadata, `@@locale`, and gen-l10n apostrophe semantics. Use `--format raw-json` to override. |
| Apple `.xcstrings` | ❌ refused | Per-locale `stringUnit` state machine. Use `--format raw-json` to override. |
| FormatJS / react-intl extracted catalog | ✅ supported | `defaultMessage` translated as ICU MessageFormat; `description` copied verbatim. |
| Lingui full mode | ❌ refused | Multi-field per-key shape. |
| YAML with anchors / aliases | ❌ refused | Modifying an anchored value mutates all aliases. Inline before translating. |
| YAML 1.1 directive (`%YAML 1.1`) | ❌ refused | Norway problem and other implicit-typing edge cases. Re-save as 1.2. |
| Multi-document YAML | ❌ refused | Split into separate files. |

**Placeholder protection.** All common placeholder syntaxes are detected and protected: `{{name}}` (i18next), `{name}` (Vue / ICU simple), `%{name}` (Rails), `%s`/`%d`/`%1$s` (printf), `$t(...)` (i18next nesting), `@:linked` (Vue), HTML tags. Strings containing ICU `{n, plural, ...}` / `{x, select, ...}` / `{x, number, ...}` are parsed and translated structure-preserving: only literal text changes, and plural branches are adjusted to the target locale's CLDR categories. A value that fails ICU validation falls back to the source value, or pass `--strict` to abort. See [`file-translate-guide.md`](file-translate-guide.md#icu-messageformat).

**Skip heuristics.** Values that look like URLs (`https?://...`), email addresses, semver versions, single characters, or ALL-CAPS short tokens (`OK`, `API`, `ID_X`) are passed through unchanged. Override with `--translate-all`.

**JSON output shape (file mode):**

```json
{
  "contentFormat": "vanilla",
  "totalLeaves": 13,
  "translated": 10,
  "skipped": { "count": 2, "reasons": { "url": 1, "all-caps-short": 1 } },
  "failed": [
    { "path": "nav.greeting", "pointer": "/nav/greeting", "tag": "PLACEHOLDER_MISMATCH", "reason": "Placeholder mismatch at nav.greeting (attempt 10/10) — missing: [{{name}}], extra: []" }
  ],
  "changed": ["/nav/home"],
  "pruned": [],
  "warnings": [],
  "pluralFallbacks": 0,
  "aborted": false,
  "outPath": "/path/to/ar.json"
}
```

Each `failed` entry keeps the dotted `path` and adds the JSON Pointer `pointer` (unambiguous when a key contains a dot) and `tag`, the error `--strict` would have thrown. The source value was written as the fallback for each. When a [locale root key](file-translate-guide.md#sync-semantics) was renamed (Rails `en:`), the summary also has `"rootLocaleKey": { "from": "en", "to": "ar" }`.

See [`docs/file-translate-guide.md`](file-translate-guide.md) for deeper coverage of format detection, sync semantics, edge cases, and refused-format rationales.

---

### `tl glossary`

Manage the glossary database.

#### `tl glossary add`

Add a term pair.

| Flag | Required | Description |
|------|----------|-------------|
| `--source <term>` | yes | Source term |
| `--target <term>` | yes | Target translation |
| `--from <lang>` | yes | Source language |
| `--to <lang>` | yes | Target language |
| `--domain <domain>` | no | Domain label (e.g. `legal`, `medical`) |
| `--note <note>` | no | Free-text note |
| `--forms <forms>` | no | Other target forms that also count as the term, separated by `\|`; `a … b` is a split form (see [glossary-guide.md](glossary-guide.md#other-forms-of-a-term)) |

```bash
tl glossary add --source "machine learning" --target "تعلم الآلة" --from en --to ar
tl glossary add --source "API" --target "واجهة برمجية" --from en --to ar --domain tech
tl glossary add --source deploy --target bereitstellen --from en --to de --forms "Bereitstellung|stellen … bereit"
```

Adding an entry that already exists (same source, target and languages) changes nothing, except that `--forms` replaces its forms. To drop all forms, remove the entry and add it again.

#### `tl glossary list`

List stored entries.

| Flag | Description |
|------|-------------|
| `--from <lang>` | Filter by source language |
| `--to <lang>` | Filter by target language |
| `--domain <domain>` | Filter by domain |
| `--json` | Output as JSON array |

```bash
tl glossary list --from en --to ar
tl glossary list --json
```

#### `tl glossary remove <id>`

Remove an entry by its ID (the ID is shown in `tl glossary list --json`). A prefix such as the 8 characters `tl glossary list` shows also works, as long as it matches only one entry. An ambiguous prefix removes nothing and lists the matching IDs.

```bash
tl glossary remove a1b2c3d4-...
```

#### `tl glossary import <file>`

Import entries from a CSV file.

```bash
tl glossary import ./terms.csv
# Imported 2 entries
tl glossary import ./terms.csv
# Imported 0 entries (2 duplicates skipped)
```

A row that already exists (same source, target and languages) is skipped, or counted as updated when it has at least one usable form: its `forms` then replace the stored ones. Blank forms, a bare `…` or `...`, and the target itself are not usable and are ignored.

See [glossary-guide.md](glossary-guide.md) for the CSV format.

#### `tl glossary export`

Export the glossary to stdout. CSV has the columns `source,target,from,to,domain,note,forms` (forms joined with `|`), which `tl glossary import` reads back.

| Flag | Description |
|------|-------------|
| `--from <lang>` | Filter by source language |
| `--to <lang>` | Filter by target language |
| `--json` | Output JSON instead of CSV |

```bash
tl glossary export --from en --to ar > my-glossary.csv
tl glossary export --json
```

---

### `tl context`

Manage context sources (local directories indexed for retrieval).

#### `tl context add <path>`

Add a directory as a context source and index it immediately. A relative path is stored as an absolute path. Adding a folder again, also through a symlink, replaces its existing source.

```bash
tl context add ~/docs/legal-corpus
```

#### `tl context list`

List registered context sources.

| Flag | Description |
|------|-------------|
| `--json` | Output as JSON |

```bash
tl context list
```

#### `tl context remove <path>`

Remove a context source and its index. The path may be relative, absolute, or go through a symlink to the folder.

```bash
tl context remove ~/docs/legal-corpus
```

#### `tl context index`

Re-index all registered context sources (picks up new/changed files).

```bash
tl context index
```

---

### `tl config`

Manage the configuration file at `~/.config/tl/config.jsonc`.

String values in the config may reference environment variables with `${VAR}`
(e.g. `"endpoint": "${OLLAMA_URL}"`); referencing an unset variable fails with
`CONFIG_INVALID`. The reference must be inside a quoted string.

A string value on a numeric field is converted to the type the
field declares — this applies both to a resolved `"${VAR}"` and to a literal
string written directly in the file: `"maxRetries": "${TL_RETRIES}"` with
`TL_RETRIES=3` loads as the number `3`, and so does `"maxRetries": "3"`
written literally. Conversion follows the field, not
the value's appearance — a string field keeps its string even when the value
looks numeric, so `"model": "${TL_MODEL}"` with `TL_MODEL=2` loads as `"2"`.
A value that can't be converted (`TL_RETRIES=abc`) fails with `CONFIG_INVALID`.

#### `tl config connect`

Configure the adapter backend.

| Flag | Default | Description |
|------|---------|-------------|
| `--model <name>` | `translategemma:latest` | Model name |
| `--endpoint <url>` | `http://localhost:11434` | Ollama API URL |

Each flag is optional and only the ones you pass are changed. The file is
rewritten with every setting spelled out and its comments dropped. If it
contains a `${VAR}` reference, the command refuses with `CONFIG_INVALID`
instead of replacing the reference with its value; edit the file by hand.

The backend is always `local` (Ollama); `TL_ADAPTER=mock` swaps in the
deterministic mock adapter for tests and smoke runs.

```bash
tl config connect --model translategemma:latest
tl config connect --endpoint http://192.168.1.10:11434
```

#### `tl config status`

Print the active configuration: model, endpoint, and the glossary and context
database paths. It does not contact the model — use a short translation for
that.

```bash
tl config status
# Backend:  local
# Model:    translategemma:latest
# Endpoint: http://localhost:11434
# Glossary: /Users/you/.config/tl/glossary.db
# Context:  /Users/you/.config/tl/context.db
```

#### `tl config path`

Print the path to the config file.

```bash
tl config path
# /Users/you/.config/tl/config.jsonc
```

---

### `tl languages`

List all supported BCP-47 language codes and their display names.

```bash
tl languages
#   af     Afrikaans
#   ar     Arabic
#   ...

tl languages --json   # output as JSON object { "ar": "Arabic", ... }
```

| Flag | Description |
|------|-------------|
| `--json` | Output as a JSON object instead of a table |

---

### `tl completion <shell>`

Print a shell completion script for `bash`, `zsh`, `fish`, or `powershell` to
stdout. The generator emits a fully static script — language codes, glossary
modes, and format choices are baked in at generate time, so completions work
without calling back into `tl` on every Tab press.

```bash
tl completion bash
tl completion zsh
tl completion fish
tl completion powershell
```

| Argument | Description |
|----------|-------------|
| `<shell>` | One of `bash`, `zsh`, `fish`, `powershell` |

**What gets completed:**
- Top-level commands (`translate`, `glossary`, `context`, `config`, `languages`, `completion`).
- Subcommands of `glossary`, `context`, and `config`.
- All long flags for each (sub)command.
- All supported language codes on `--from` and `--to`.
- Choice values: `--glossary {prefer,strict}`, `--format {auto,json,yaml,raw-json,raw-yaml}`, completion `<shell>`.
- File path completion for `--image`, `--file`, `--out`, `glossary import <file>`, `context add|remove <path>`. Path completion is delegated to the shell's built-in file completion — zsh additionally restricts by extension where useful.

#### Install — bash

```bash
# Current shell only:
eval "$(tl completion bash)"

# Persistent (per-user):
tl completion bash >> ~/.bashrc

# System-wide (requires sudo):
tl completion bash | sudo tee /etc/bash_completion.d/tl > /dev/null
```

#### Install — zsh

```bash
# Persistent (recommended — user-owned directory):
mkdir -p ~/.zsh/completions
tl completion zsh > ~/.zsh/completions/_tl
# Then in ~/.zshrc:
#   fpath=(~/.zsh/completions $fpath)
#   autoload -U compinit && compinit

# Or drop into a directory already on fpath
# (may require sudo — ${fpath[1]} is typically system-owned, e.g.
# /usr/share/zsh/site-functions or a Homebrew path):
tl completion zsh > "${fpath[1]}/_tl"

# Current shell only:
eval "$(tl completion zsh)"
```

After installing, run `compinit` (or open a new shell) to activate.

#### Install — fish

```bash
mkdir -p ~/.config/fish/completions
tl completion fish > ~/.config/fish/completions/tl.fish
```

Fish auto-loads completion files from that directory. Open a new shell or
`source` the file to activate immediately.

#### Install — PowerShell

Works in Windows PowerShell 5.1 and PowerShell 7.

```powershell
# Current shell only:
tl completion powershell | Out-String | Invoke-Expression

# Persistent (per-user): create your profile if it doesn't exist yet
if (!(Test-Path $PROFILE)) { New-Item -ItemType File -Path $PROFILE -Force }
Add-Content $PROFILE "`ntl completion powershell | Out-String | Invoke-Expression"
```

Open a new shell, or run `. $PROFILE`, to activate. The profile line runs `tl`
at each start, so completions stay current after an upgrade. Windows PowerShell
and PowerShell 7 have separate profiles, so repeat the persistent step in each
one you use.

Where `tl` has nothing to suggest, such as after `--max-size`, PowerShell lists
files instead. Windows PowerShell 5.1 suggests nothing for a bare `-` or `--`:
press Tab after the space, or type a letter first (`--f`).

If PowerShell reports that running scripts is disabled, allow local scripts for
your user with `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

#### Notes

- The completion script does **not** require `tl` to be on `PATH` at completion time — language codes and choices are baked in at generate time.
- Re-run `tl completion <shell>` after upgrading `tl` if new commands or flags were added.

---

## Environment Variables

| Variable | Description |
|----------|-------------|
| `TL_ADAPTER` | `mock` runs the deterministic mock adapter (no Ollama needed) — intended for tests and smoke runs. `ollama` or unset uses Ollama; any other value warns and falls back to Ollama. |
| `NO_COLOR` | Set to any value to turn off colored output. |

---

## RTL languages and terminal compatibility

When translating to a right-to-left language (Arabic, Hebrew, Persian, Urdu,
etc.), the visual quality of `tl`'s output depends almost entirely on which
terminal you run it in. `tl` itself emits canonical logical-order UTF-8 — it
is up to the terminal to perform Arabic letter joining (shaping) and
Unicode UAX#9 BiDi reordering.

As of April 2026, only a minority of popular terminals do this correctly.
The table below summarizes verified behavior; if your terminal is not
listed, assume it does not support RTL.

| Terminal | Shaping (letter joining) | BiDi reorder (UAX#9) | Notes |
|----------|---|---|---|
| GNOME Terminal / VTE | Yes | Yes | `enable-bidi` is on by default. Recommended on Linux. |
| Konsole (KDE) | Yes | Yes | Renders RTL from the right edge of the pane. Recommended on KDE. |
| mlterm | Yes | Yes | Reference implementation for RTL terminals. |
| iTerm2 ≥ 3.6 | Yes (experimental) | Partial | Enable Settings → General → Experimental → "Enable support for right-to-left scripts". Mixed LTR/RTL still imperfect. Recommended on macOS. |
| macOS Terminal.app | No | Partial | Reorders, but does not join Arabic letters. |
| Ghostty | No | No | Tracking [ghostty#11079](https://github.com/ghostty-org/ghostty/pull/11079) and [#1442](https://github.com/ghostty-org/ghostty/issues/1442). Until merged, Arabic appears in logical-LTR order. |
| kitty | No | No | Has `force_ltr`; recommended workaround is piping through GNU FriBidi externally. |
| WezTerm | No | Opt-in | `experimental_bidi = true` enables UAX#9 but with known glyph-width bugs. |
| Alacritty | No | No | Explicit non-goal. |
| Windows Terminal | No | No | Tracking [microsoft/terminal#19076](https://github.com/microsoft/terminal/issues/19076). |
| Warp | No | No | Documented in [warpdotdev/Warp#3589](https://github.com/warpdotdev/Warp/issues/3589). |
| VS Code integrated terminal | No | No | xterm.js limitation. |
| tmux (passthrough) | n/a | Breaks layout | tmux corrupts pane geometry on logical-order RTL regardless of host. See [tmux#2425](https://github.com/tmux/tmux/issues/2425). |

**Recommendation:** if you regularly translate to Arabic or another RTL
language, use one of the terminals in the top four rows. On macOS, the
practical choice is **iTerm2 with the experimental RTL flag enabled**. On
Linux, **Konsole** or **GNOME Terminal** work out of the box.

**Piping and files are always correct:** `tl` emits canonical logical-order
UTF-8 to non-TTY destinations (`tl ... > out.txt`, `tl ... | grep`,
`tl ... --json`), so RTL output remains correct and searchable in any text
editor or downstream tool — only the live terminal display is affected by
the limitations above.

---

## Exit Codes

| Code | Meaning |
|------|---------|
| `0` | Success |
| `1` | Error (adapter failure, glossary strict miss, config invalid, etc.) |
| `2` | File mode: some keys failed and fell back to the source value |
| `130` / `143` | Interrupted by `SIGINT` (Ctrl+C) / `SIGTERM` |

Error messages are printed to stderr with an actionable hint when available.
With `--json` (`translate`, `glossary list`, `glossary export`, `context list`)
the error is a single JSON line on stderr instead:

```json
{"error":"CONFIG_INVALID","message":"Config file is not valid JSONC: ...","hint":"Fix the syntax in /Users/you/.config/tl/config.jsonc"}
```

`error` is the error tag (`TRANSLATION_FAILED` for an unexpected non-`tl` error)
and `hint` is `null` when there is none.
