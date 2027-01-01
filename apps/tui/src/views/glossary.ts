import {
  BoxRenderable,
  TextRenderable,
  InputRenderable,
  InputRenderableEvents,
  SelectRenderableEvents,
  type CliRenderer,
} from "@opentui/core";
import type { GlossaryEntry } from "@translate-local/shared/types";
import { hasRtlChars, isSupported } from "@translate-local/shared/utils/language";
import type { AppState } from "../index";
import type { View } from "./translate";
import { makeLangPicker, destroyById } from "./widgets";
import { C } from "../theme";

export function makeGlossaryView(state: AppState, parent: BoxRenderable): View {
  const { renderer, glossaryStore, config } = state;

  const container = new BoxRenderable(renderer, {
    id: "glossary-view",
    flexDirection: "column",
    flexGrow: 1,
    width: "100%",
  });
  parent.add(container);

  // Table header
  const tableHeader = new BoxRenderable(renderer, {
    id: "glossary-table-header",
    flexDirection: "row",
    height: 1,
    width: "100%",
  });
  container.add(tableHeader);
  tableHeader.add(new TextRenderable(renderer, { id: "th-id",  content: "ID      ",  fg: C.textMuted, width: 10 }));
  tableHeader.add(new TextRenderable(renderer, { id: "th-src", content: "SOURCE TERM         ", fg: C.textMuted, width: 20 }));
  tableHeader.add(new TextRenderable(renderer, { id: "th-tgt", content: "TRANSLATION         ", fg: C.textMuted, width: 20 }));
  tableHeader.add(new TextRenderable(renderer, { id: "th-lng", content: "PAIR        ",        fg: C.textMuted, width: 12 }));

  // Header separator
  const headerSep = new BoxRenderable(renderer, { id: "glossary-header-sep", height: 1, width: "100%" });
  container.add(headerSep);
  headerSep.add(new TextRenderable(renderer, { id: "header-sep-line", content: "─".repeat(120), fg: C.borderSubtle }));

  // List area
  const listContainer = new BoxRenderable(renderer, {
    id: "glossary-list",
    flexDirection: "column",
    flexGrow: 1,
    width: "100%",
  });
  container.add(listContainer);

  // Add form — two rows: text inputs on top, lang pickers below
  const formContainer = new BoxRenderable(renderer, {
    id: "glossary-form",
    flexDirection: "column",
    height: 2,
    width: "100%",
  });
  container.add(formContainer);

  const termRow = new BoxRenderable(renderer, { id: "glossary-term-row", flexDirection: "row", height: 1, width: "100%" });
  formContainer.add(termRow);
  // At 80 columns the row is too narrow for everything: the previews give way, never the labels.
  termRow.add(new TextRenderable(renderer, { id: "src-label", content: "SRC ", fg: C.textMuted, flexShrink: 0 }));
  const srcInput = new InputRenderable(renderer, { id: "g-src-input", width: 20, placeholder: "source term" });
  termRow.add(srcInput);
  const srcRtlPreview = new TextRenderable(renderer, { id: "g-src-rtl-preview", content: "", fg: C.textMuted, width: 22, flexShrink: 1, wrapMode: "none" });
  termRow.add(srcRtlPreview);
  termRow.add(new TextRenderable(renderer, { id: "tgt-label", content: "  TGT ", fg: C.textMuted, flexShrink: 0 }));
  const tgtInput = new InputRenderable(renderer, { id: "g-tgt-input", width: 20, placeholder: "target term" });
  termRow.add(tgtInput);
  const rtlPreview = new TextRenderable(renderer, { id: "g-rtl-preview", content: "", fg: C.textMuted, width: 22, flexShrink: 1, wrapMode: "none" });
  termRow.add(rtlPreview);

  const langRow = new BoxRenderable(renderer, { id: "glossary-lang-row", flexDirection: "row", height: 1, width: "100%" });
  formContainer.add(langRow);
  langRow.add(new TextRenderable(renderer, { id: "from-label", content: "FROM ", fg: C.textMuted }));
  // An entry needs a real source language, so this picker has no "auto".
  const defaultFrom = config.defaults.sourceLang === "auto" ? "en" : config.defaults.sourceLang;
  const fromPicker = makeLangPicker(renderer, "g-from-picker", defaultFrom, false);
  langRow.add(fromPicker.renderable);
  langRow.add(new TextRenderable(renderer, { id: "arrow-g", content: "  →  ", fg: C.accent }));
  langRow.add(new TextRenderable(renderer, { id: "to-label-g", content: "TO ", fg: C.textMuted }));
  const toPicker = makeLangPicker(renderer, "g-to-picker", config.defaults?.targetLang ?? "ar", false);
  langRow.add(toPicker.renderable);
  const addHint = new TextRenderable(renderer, { id: "add-hint", content: "" });
  langRow.add(addHint);

  // A picker holds an unsupported code from the config until a language is picked.
  const langsSupported = () => isSupported(fromPicker.getValue()) && isSupported(toPicker.getValue());
  function updateAddHint() {
    const ok = langsSupported();
    addHint.content = ok ? "  [Enter] + Add" : "  Pick a language first";
    addHint.fg = ok ? C.accent : C.red;
  }
  updateAddHint();
  for (const picker of [fromPicker, toPicker]) picker.renderable.on(SelectRenderableEvents.SELECTION_CHANGED, updateAddHint);

  // Footer
  const footer = new BoxRenderable(renderer, { id: "glossary-footer", flexDirection: "row", height: 1, width: "100%" });
  container.add(footer);
  footer.add(new TextRenderable(renderer, {
    id: "glossary-footer-text",
    content: "↑↓ navigate  ·  Ctrl+D delete  ·  Tab switch view  ·  Ctrl+Q quit  ",
    fg: C.textMuted,
  }));

  let selectedIdx = 0;
  let entries: GlossaryEntry[] = [];

  srcInput.onContentChange = () => {
    const val = srcInput.value;
    srcRtlPreview.content = val && hasRtlChars(val) ? `→ ${val}` : "";
  };

  tgtInput.onContentChange = () => {
    const val = tgtInput.value;
    rtlPreview.content = val && hasRtlChars(val) ? `→ ${val}` : "";
  };

  function refreshList() {
    for (const child of [...listContainer.getChildren()]) {
      child.destroyRecursively();
    }
    try {
      entries = glossaryStore.list();
    } catch {
      entries = [];
    }
    destroyById(footer, "glossary-entry-count");
    footer.add(new TextRenderable(renderer, {
      id: "glossary-entry-count",
      content: `${entries.length} ${entries.length === 1 ? "entry" : "entries"}`,
      fg: C.textMuted,
    }));
    if (entries.length === 0) {
      listContainer.add(new TextRenderable(renderer, { id: "empty-msg", content: "No glossary entries. Add one below.", fg: C.textMuted }));
      return;
    }
    if (selectedIdx >= entries.length) selectedIdx = entries.length - 1;
    entries.forEach((e, idx) => {
      const selected = idx === selectedIdx;
      const row = new BoxRenderable(renderer, {
        id: `row-${e.id}`,
        flexDirection: "row",
        backgroundColor: selected ? C.selectionBg : undefined,
      });
      row.add(new TextRenderable(renderer, { id: `id-${e.id}`,  content: e.id.slice(0, 8), width: 10, fg: C.textMuted }));
      row.add(new TextRenderable(renderer, { id: `src-${e.id}`, content: e.sourceTerm, width: 20, fg: C.textPrimary }));
      // The terminal applies BiDi itself, as on the Translate tab, so don't reverse.
      row.add(new TextRenderable(renderer, { id: `tgt-${e.id}`, content: e.targetTerm, width: 20, fg: C.textPrimary }));
      row.add(new TextRenderable(renderer, { id: `lng-${e.id}`, content: `[${e.sourceLang}→${e.targetLang}]`, width: 12, fg: C.textSecondary }));
      listContainer.add(row);
    });
  }

  refreshList();

  function updateSelection(newIdx: number) {
    const oldIdx = selectedIdx;
    selectedIdx = newIdx;
    // Only update background colors — no DB query, no DOM rebuild
    const children = listContainer.getChildren() as BoxRenderable[];
    const oldRow = children.find(c => c.id === `row-${entries[oldIdx]?.id}`);
    const newRow = children.find(c => c.id === `row-${entries[newIdx]?.id}`);
    if (oldRow) oldRow.backgroundColor = undefined;
    if (newRow) newRow.backgroundColor = C.selectionBg;
  }

  // List keys. They work from the text inputs, where the focus starts, but
  // a focused language picker keeps its keys. This runs before the focused
  // renderable handles the key, so it sees the inputs as they were.
  // A held Ctrl+D arrives as ordinary key presses, so once it has edited the
  // form it deletes no entry until another key is pressed.
  let ctrlDEdits = false;
  renderer.keyInput.on("keypress", (key) => {
    if (!container.visible) return;
    if (!(key.name === "d" && key.ctrl)) ctrlDEdits = false;
    else if (srcInput.value || tgtInput.value) ctrlDEdits = true;
    if (fromPicker.renderable.focused || toPicker.renderable.focused) return;
    if (key.name === "up") {
      if (selectedIdx > 0) updateSelection(selectedIdx - 1);
      return;
    }
    if (key.name === "down") {
      if (selectedIdx < entries.length - 1) updateSelection(selectedIdx + 1);
      return;
    }
    if (key.name === "d" && key.ctrl) {
      // With text in the form, Ctrl+D is the input's delete key.
      if (!ctrlDEdits && entries[selectedIdx]) {
        glossaryStore.remove(entries[selectedIdx].id);
        refreshList();
      }
    }
  });

  // Add entry on Enter in tgt field (last text input; lang pickers are already set)
  tgtInput.on(InputRenderableEvents.ENTER, () => {
    const src = srcInput.value.trim();
    const tgt = tgtInput.value.trim();
    const from = fromPicker.getValue();
    const to = toPicker.getValue();
    if (!src || !tgt || !langsSupported()) return;

    glossaryStore.add({ sourceTerm: src, targetTerm: tgt, sourceLang: from, targetLang: to });
    srcInput.value = "";
    tgtInput.value = "";
    srcRtlPreview.content = "";
    rtlPreview.content = "";
    srcInput.focus();
    refreshList();
  });

  return {
    container,
    focus() {
      srcInput.focus();
    },
  };
}
