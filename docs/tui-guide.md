# TUI Guide

Launch the interactive terminal UI with no arguments:

```bash
tl
```

---

## Layout

The TUI has two tabs; **Tab** cycles between them (it wraps, so pressing it twice returns you):

- **Translate** — side-by-side source and target panes
- **Glossary** — manage glossary entries

---

## Translate Tab

### Basic usage

1. Type or paste your text; the source pane has the focus when the TUI starts
2. Press **Ctrl+T** to translate
3. The translation appears in the right pane

Language selectors at the top control the source and target languages. They start at `defaults.sourceLang` (auto-detect unless you change it) and `defaults.targetLang` (Arabic) from your config. Click one, then press **Up/Down** to change it, and click the source pane again before you press **Ctrl+T**.

If a default in your config isn't a supported language code, its selector shows `Unsupported:` and the code. **Ctrl+T** then reports it instead of translating, until you pick another language or fix the config.

The status bar at the bottom shows translation progress, then the duration (plus glossary coverage when a glossary term matched) after each translation, or `Error` when one fails, with the whole message and its hint on the lines below. Scroll a very long message with the mouse wheel. An amber dot with "Placeholders: not all kept" means the translation lost or changed a placeholder such as `{name}` or `%s`, so check it before you use it.

Pressing **Ctrl+T** again while a translation is running cancels it (the model stops generating) and starts a new one.

Translations use the same settings as the CLI: `TL_ADAPTER`, the glossary mode and retries from your config, and snippets from your [context sources](context-guide.md).

### Image translation

The TUI can translate text in images. Put the image's path in the source pane in one of three ways, then press **Ctrl+T**:

**1. Drag and drop** — drag an image from Finder into the source pane. The path is detected and inserted in single quotes.

**2. Paste a path** — paste an image file path directly. It is put in single quotes too.

**3. Embed in text** — include an image path inline using single quotes:

```
Translate this: '/path/to/screenshot.png' — what does it say?
```

Only the text in the image is translated. The words around the path aren't sent to the model; they are used only to look up [context](context-guide.md) snippets.

Supported formats: `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.bmp` (up to 10 MB)

---

## Glossary Tab

View, add, and delete glossary entries.

### Adding an entry

1. Set the source and target languages: click a selector, then press **Up/Down**. They start at `defaults.sourceLang` and `defaults.targetLang`; the source selector has no auto-detect, so with the default `auto` it starts on English. While a selector shows `Unsupported:`, nothing is saved until you pick a language
2. Type the source term in the left input. It has the focus when you open the tab; click it if you changed a language
3. Click the right input and type the target translation (**Tab** switches tabs, not fields)
4. Press **Enter** in the target input to save. The form empties and the focus returns to the source input, ready for the next term

Right-to-left terms are listed in their stored order, like the output of the Translate tab. A terminal with BiDi support puts them in reading order; in one without it, their letters run left to right.

### Deleting an entry

Highlight an entry with **Up/Down**, then press **Ctrl+D** to delete it. There is no confirmation.

Both form inputs must be empty; while either holds text, **Ctrl+D** only edits the input. If you emptied the input with **Ctrl+D**, press another key, such as **Up/Down**, before **Ctrl+D** deletes an entry. While a language selector is focused, **Up/Down** change the language and **Ctrl+D** does nothing, so click an input to get back to the list.

---

## Keybindings

| Key | Action |
|-----|--------|
| **Ctrl+T** | Translate (cancels a running translation and starts a new one) |
| **Tab** | Switch to the other tab |
| **Up / Down** | Glossary tab: move the highlight in the list, also from the text inputs. With a language selector clicked (either tab): change the language instead |
| **Ctrl+D** | Glossary tab: delete the highlighted entry, when both inputs are empty and no language selector is focused |
| **Ctrl+Q** / **Ctrl+C** | Quit |

---

## Exit

Quitting restores the terminal immediately, cancels any running translation, then unloads the model from memory (waiting at most 3 s) and closes the databases. Use **Ctrl+Q** or **Ctrl+C**.

---

## File mode

File translation (`tl translate --file <path>`) is CLI-only. The TUI does not currently expose this feature. Use the CLI directly, or translate one string at a time in the Translate tab.
