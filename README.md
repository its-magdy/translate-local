# tl

> A CLI-first translation tool that enforces glossary terms, pulls context from local files, and runs on a local model — no translation API required.

Most translation tools are black boxes: you send text, you get text back, and you hope your domain-specific terminology survived. `tl` is different. It lets you define term pairs that the model must respect, index your own documents as context, and translate whole i18n catalogs key by key — all locally via Ollama, without sending your text to any external service.

[![CI](https://github.com/its-magdy/translate-local/actions/workflows/ci.yml/badge.svg)](https://github.com/its-magdy/translate-local/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@translate-local/tl)](https://www.npmjs.com/package/@translate-local/tl)
[![npm downloads](https://img.shields.io/npm/dm/@translate-local/tl)](https://www.npmjs.com/package/@translate-local/tl)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

---

- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Setup](#setup)
- [Usage](#usage)
  - [Translate text](#translate-text)
  - [File translation](#file-translation)
  - [Glossary](#glossary)
  - [Context sources](#context-sources)
  - [Config](#config)
  - [Interactive TUI](#interactive-tui)
- [How terms are enforced](#how-terms-are-enforced)
- [Command reference](#command-reference)
- [Running tests](#running-tests)
- [Contributing](#contributing)
- [License](#license)

---

## Prerequisites

- [Ollama](https://ollama.com) with `translategemma:latest` pulled
- (Contributors only) [Bun](https://bun.sh) 1.4.3, the version pinned in `package.json` (`packageManager`)

## Installation

`tl` ships as a self-contained binary — no Bun, Node, or other runtime needed after install.

### macOS — Homebrew (recommended)

```bash
brew install its-magdy/tap/tl
```

Installs `tl` and keeps it up to date with `brew upgrade tl`.

### macOS / Linux — install script

```bash
curl -fsSL https://raw.githubusercontent.com/its-magdy/translate-local/main/install.sh | sh
```

Auto-detects your platform and architecture, installs to `~/.local/bin`, and patches your shell profile. No `sudo` required. The binary is verified against the release's `SHA256SUMS` before it is installed; on a mismatch (or if no SHA-256 tool is available) the script aborts without installing anything. To install elsewhere, end the command with `| TL_INSTALL=<dir> sh`; for a specific release, end it with `| sh -s -- --version X.Y.Z`.

### npm / bun

```bash
npm install -g @translate-local/tl
# or
bun add -g @translate-local/tl
# or run without installing
bunx @translate-local/tl "hello" --to ar
```

### Direct binary download

Download for your platform from the [latest release](https://github.com/its-magdy/translate-local/releases/latest) and place the binary on your `PATH`.

| Platform | Binary |
|----------|--------|
| macOS — Apple Silicon | `tl-darwin-arm64` |
| macOS — Intel | `tl-darwin-x64` |
| Linux — x64 | `tl-linux-x64` |
| Linux — ARM64 | `tl-linux-arm64` |
| Windows — x64 | `tl-windows-x64.exe` |

Verify manual downloads against the `SHA256SUMS` file from the same release (`sha256sum -c --ignore-missing SHA256SUMS` on Linux, `shasum -a 256 -c --ignore-missing SHA256SUMS` on macOS). Since 0.5.5 you can also check that a binary was built by this repository's release workflow: `gh attestation verify tl-darwin-arm64 --repo its-magdy/translate-local`.

### Develop / contribute to tl

```bash
git clone https://github.com/its-magdy/translate-local.git
cd translate-local
bun install
cd apps/cli && bun link
```

To build a release-style binary locally:

```bash
cd apps/cli && bun run build
./dist/tl --version
```

---

## Setup

```bash
ollama pull translategemma:latest
tl config connect --model translategemma:latest
```

Config lives at `~/.config/tl/config.jsonc` (`tl config path` prints it); the glossary and context databases sit beside it.

---

## Usage

### Translate text

Translate a string with automatic language detection:

```bash
tl "good morning" --to ar
```

Specify source and target explicitly:

```bash
tl "good morning" --from en --to ar
```

`tl translate` is the explicit form — these two are equivalent:

```bash
tl "hello world" --from en --to es
tl translate "hello world" --from en --to es
```

Without a text argument, `tl` translates piped stdin (pass at least one argument, since `tl` alone opens the TUI):

```bash
echo "good morning" | tl --to ar
```

Placeholders such as `{name}`, `{{count}}`, `%{name}` and `%s` come back as written; if the model can't keep them after 3 attempts, `tl` warns on stderr.

The translation goes to **stdout**; timing and glossary coverage go to **stderr**, so `$(tl ...)` and pipes stay clean. Tokens stream live only when stdout is a terminal.

#### Image translation

Pass `--image` with a path to extract and translate text from an image (`.png .jpg .jpeg .webp .gif .bmp`, up to 10 MB):

```bash
tl translate --image /path/to/sign.jpg --to ar
tl translate --image /path/to/menu.png --from en --to es --glossary strict
tl translate --image /path/to/doc.jpg --to fr --json
```

#### File translation

Translate a JSON or YAML i18n catalog. By default, only missing/empty keys in the target are translated; existing translations are preserved.

```bash
# en.json → ar.json (auto-inferred output path)
tl translate --file en.json --to ar

# Re-translate everything
tl translate --file en.json --to ar --force

# Preview without writing or calling the model
tl translate --file en.json --to ar --dry-run

# Remove keys that were deleted from the source
tl translate --file en.json --to ar --prune
```

File-mode flags:

| Flag | Default | Description |
|------|---------|-------------|
| `--out <path>` | inferred | Output path, when no locale token can be inferred from the source filename |
| `--force` | off | Re-translate every leaf, overwriting existing target values |
| `--dry-run` | off | Report what would change; write nothing and never contact the model |
| `--prune` | off | Delete target keys the source no longer has (target-only plural forms are kept) |
| `--allow-large-prune` | off | Confirm a `--prune` that would remove more than half the target |
| `--format <fmt>` | `auto` | `auto`, `json`, `yaml`, `raw-json`, `raw-yaml` — `raw-*` bypasses format refusals |
| `--strict` | off | Abort on the first failed key instead of falling back to the source value |
| `--translate-all` | off | Bypass the URL / email / semver / ALL-CAPS skip heuristics |
| `--max-size <mb>` | `20` | Source file size cap |

Keys whose source string changed since the last run are re-translated too: `tl` records a hash per source key in a per-target lock under `.tl/locks/` at your project root (never inside the locale directory). Commit `.tl/`.

Recognized layouts: `en.json` → `ar.json`, `messages.en.yaml` → `messages.ar.yaml`, `locales/en/common.json` → `locales/ar/common.json`. Pass `--out <path>` when no locale token can be inferred.

Supports vanilla JSON (flat or nested), YAML (Rails / Hugo / Symfony, with comments, key order and block scalars preserved), i18next plural-key files, and FormatJS / react-intl catalogs. ICU MessageFormat (`{n, plural, ...}`, `{x, select, ...}`) is translated structure-preserving, with plural branches regenerated for the target locale's CLDR categories. Placeholders (`{{name}}`, `%{name}`, `%1$s`, `$t(...)`, HTML tags) are masked before translation and verified afterwards. ARB and xcstrings are refused by default — use `--format raw-json` to bypass at your own risk.

See [`docs/file-translate-guide.md`](docs/file-translate-guide.md) for sync semantics, lock files, placeholder protection, edge-case behavior, and refused-format rationales.

#### JSON output

```bash
tl "good morning" --from en --to ar --json
```

```json
{
  "translated": "صباح الخير",
  "sourceLang": "en",
  "targetLang": "ar",
  "glossaryCoverage": 1,
  "missingTerms": [],
  "glossaryTerms": 0,
  "metadata": { "adapter": "translate-gemma-local", "durationMs": 5065, "retries": 0 }
}
```

`metadata` also carries `repaired`, `tagChecked`, `keptWord` and `tagDrift` when those passes ran (see [How terms are enforced](#how-terms-are-enforced)), and `placeholderMismatch` when a placeholder was lost. The [CLI reference](docs/cli-reference.md#tl-translate-text) describes each field.

#### Glossary mode

`--glossary prefer` (default) guides the model toward your term pairs, retries twice when a term is missing, keeps the best attempt, and never fails over a missed term.

`--glossary strict` retries up to `glossary.maxRetries` times (default 2) and exits `1` if a term is still missing:

```bash
tl "neural network training" --from en --to ar --glossary strict
```

---

### Glossary

The glossary is a local SQLite database of term pairs. During translation, matched terms are injected as XML tags so the model knows exactly which target word to use.

**Add a term:**

```bash
tl glossary add \
  --source "machine learning" \
  --target "تعلم الآلة" \
  --from en \
  --to ar \
  --domain tech
```

**Accept the term's other forms** so a correctly inflected translation isn't retried:

```bash
tl glossary add --source deploy --target bereitstellen --from en --to de \
  --forms "Bereitstellung|bereitgestellt|stellen … bereit"
```

A form with `…` is a split form: its parts must appear in order within one sentence.

**List terms:**

```bash
tl glossary list --from en --to ar
```

**Import from CSV:**

```bash
tl glossary import ./terms.csv
```

CSV columns: `source,target,from,to,domain,note,forms` — the last three are optional, and files without a `forms` column still import.

**Export:**

```bash
tl glossary export --from en --to ar > backup.csv
```

**Remove by ID:**

```bash
tl glossary remove <id>
```

See [docs/glossary-guide.md](docs/glossary-guide.md) for matching rules, language fallback, and the full reference.

---

### Context sources

Index local `.md`, `.txt`, `.mdx`, or `.rst` files. On each translation, the most relevant passages (by TF-IDF cosine similarity, filtered by `context.minRelevance`) are added to the prompt as reference material.

**Add a directory:**

```bash
tl context add ~/docs/legal-corpus
```

**List sources:**

```bash
tl context list
```

**Re-index after file changes:**

```bash
tl context index
```

**Remove a source:**

```bash
tl context remove ~/docs/legal-corpus
```

See [docs/context-guide.md](docs/context-guide.md) for retrieval tuning options.

---

### Config

```bash
tl config status            # show current config and db paths
tl config path              # print config file location
tl config connect --model translategemma:latest --endpoint http://localhost:11434
```

`~/.config/tl/config.jsonc` is JSONC (comments allowed) and supports `${VAR}` environment references inside quoted strings:

```jsonc
{
  "adapter": { "local": { "model": "translategemma:latest", "endpoint": "${OLLAMA_URL}" } },
  "glossary": { "mode": "prefer", "maxRetries": 2 },
  "context": { "maxSnippets": 3, "minRelevance": 0.09 },
  "defaults": { "sourceLang": "auto", "targetLang": "ar" }
}
```

---

### Interactive TUI

Run `tl` with no arguments:

```bash
tl
```

The terminal UI opens with a **Translate** tab (side-by-side source/target panes) and a **Glossary** tab for managing term pairs. Supports image translation via drag-and-drop or pasting an image path into the source pane.

See [docs/tui-guide.md](docs/tui-guide.md) for keybindings and workflows.

---

## How terms are enforced

A glossary term is not just a prompt hint — `tl` checks the output and fixes what it can:

1. **Coverage check** — the target term (or one of its `--forms`) must appear in the output. Inflections count, so Arabic `الكتاب` covers `كتاب`.
2. **Retries** — a missed term is retried with a reminder listing the missing terms; the last retry is code-switched, handing the model the target term inside the source sentence.
3. **Tag repair** — the model usually echoes `<term>` tags. `tl` replaces the tagged word with the glossary term, keeping the model's own form when it is one (`hôtes`, `Bereitstellung`) and its sentence-initial capital. When the tag sits on a different word while the term is already elsewhere in the sentence, one extra model call decides whether to keep that word (`metadata.tagChecked`, `metadata.keptWord`). When the tag covers several words next to the term and the term is missing, that call's answer is returned instead if it still has those words (`metadata.tagDrift`).
4. **Deterministic fix-ups** — stray quotes around a term are dropped, French/Italian articles are elided (`le hôte` → `l'hôte`), the Arabic article is attached (`بالـ نشر` → `بالنشر`), and a full stop the model added to a source without one is removed (`Save changes` → `Enregistrer les modifications`).
5. **Agreement repair** — when a term was forced into the output, one extra model call fixes gender/case agreement around it (`eine neue Zweig` → `einen neuen Zweig`). The repair is kept only if every term and placeholder survives (`metadata.repaired`).

Details and benchmark numbers: [docs/glossary-guide.md](docs/glossary-guide.md).

---

## Command reference

| Command | Description |
|---------|-------------|
| `tl <text>` | Translate text (shorthand for `tl translate`) |
| `tl translate <text>` | Translate with explicit subcommand |
| `tl translate --image <path>` | Extract and translate text from an image |
| `tl translate --file <path>` | Translate a JSON / YAML i18n catalog |
| `tl glossary add` | Add a glossary term pair |
| `tl glossary list` | List glossary entries |
| `tl glossary remove <id>` | Remove an entry by ID (or ID prefix) |
| `tl glossary import <file>` | Import term pairs from CSV |
| `tl glossary export` | Export glossary to CSV or JSON |
| `tl context add <path>` | Register and index a directory |
| `tl context list` | List registered context sources |
| `tl context remove <path>` | Remove a context source |
| `tl context index` | Re-index all context sources |
| `tl config connect` | Configure the model and endpoint |
| `tl config status` | Show config and database paths |
| `tl config path` | Print config file path |
| `tl languages` | List supported language codes |
| `tl completion <shell>` | Print a shell completion script (`bash`, `zsh`, `fish`, `powershell`) |

**Flags shared by every `tl translate` mode:**

| Flag | Default | Description |
|------|---------|-------------|
| `--from <lang>` | config `defaults.sourceLang` (`auto`) | Source language (BCP-47) |
| `--to <lang>` | config `defaults.targetLang` (`ar`) | Target language (BCP-47) |
| `--glossary <mode>` | config `glossary.mode` (`prefer`) | `prefer` or `strict` |
| `--json` | off | Output JSON (errors become `{ "error", "message", "hint" }` on stderr) |

**Environment variables:**

| Variable | Description |
|----------|-------------|
| `TL_ADAPTER` | `mock` runs the deterministic mock adapter (tests and smoke runs); anything else uses Ollama |
| `NO_COLOR` | Set to any value to turn off colored output |

**Exit codes:**

| Code | Meaning |
|------|---------|
| `0` | Success |
| `1` | Error (adapter failure, strict glossary miss, invalid config, …) |
| `2` | File mode: some keys failed and fell back to the source value |
| `130` / `143` | Interrupted by Ctrl+C (`SIGINT`) / `SIGTERM` — finished keys are written first |

**Docs:**
- [docs/cli-reference.md](docs/cli-reference.md) — full CLI flag reference, shell completion, RTL terminal support
- [docs/file-translate-guide.md](docs/file-translate-guide.md) — catalog translation, sync semantics, lock files
- [docs/glossary-guide.md](docs/glossary-guide.md) — glossary CSV format, term matching, enforcement passes
- [docs/context-guide.md](docs/context-guide.md) — context retrieval tuning
- [docs/tui-guide.md](docs/tui-guide.md) — TUI usage and keybindings
- [docs/adapter-development.md](docs/adapter-development.md) — building custom adapters

---

## Running tests

```bash
# Unit + integration tests (pipeline, SQLite, mock adapter)
bun run test

# Adapter tests (requires Ollama)
TEST_ADAPTER=1 bun run test
```

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for dev setup, branch strategy, and the pre-commit checklist.

---

## License

MIT — see [LICENSE](LICENSE).
