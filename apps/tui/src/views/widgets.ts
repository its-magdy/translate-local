import { SelectRenderable, type CliRenderer, type Renderable } from "@opentui/core";
import { LANG_NAMES } from "@translate-local/shared/constants";

const PICKER_LANGUAGES = [
  { code: "auto", name: "Auto-detect" },
  ...Object.entries(LANG_NAMES).map(([code, name]) => ({ code, name })),
];

const LANG_OPTIONS_WITH_AUTO = PICKER_LANGUAGES.map(l => ({
  name: `${l.code.padEnd(6)} ${l.name}`,
  description: "",
  value: l.code,
}));

// "auto" is always index 0 by construction.
const LANG_OPTIONS_NO_AUTO = LANG_OPTIONS_WITH_AUTO.slice(1);

// Destroy (not just remove) a child by id; a missing id is a no-op.
// remove() only detaches: the renderable stays in OpenTUI's global registry
// with its native text buffers and yoga node until destroy(), which also
// detaches it from the parent. Takes any parent with getRenderable(), since
// ScrollBox.content is not a Renderable.
export function destroyById(parent: Pick<Renderable, "getRenderable">, id: string): void {
  parent.getRenderable(id)?.destroyRecursively();
}

export interface LangPicker {
  renderable: SelectRenderable;
  getValue(): string;
}

export function makeLangPicker(
  renderer: CliRenderer,
  id: string,
  defaultCode: string,
  includeAuto: boolean,
): LangPicker {
  const options = includeAuto ? LANG_OPTIONS_WITH_AUTO : LANG_OPTIONS_NO_AUTO;
  const idx = options.findIndex(o => o.value === defaultCode);
  const initialIndex = idx >= 0 ? idx : 0;
  const renderable = new SelectRenderable(renderer, {
    id,
    width: 22,
    height: 1,
    options,
    showDescription: false,
    wrapSelection: true,
    selectedIndex: initialIndex,
  });
  // The constructor sets _selectedIndex but never calls updateScrollOffset, so
  // scrollOffset stays 0 and the widget shows item 0 regardless of selectedIndex.
  // Force the setter's change detection by briefly resetting to 0, then restoring.
  if (initialIndex > 0) {
    renderable.selectedIndex = 0;
    renderable.selectedIndex = initialIndex;
  }
  return {
    renderable,
    getValue() {
      return renderable.getSelectedOption()?.value ?? defaultCode;
    },
  };
}
