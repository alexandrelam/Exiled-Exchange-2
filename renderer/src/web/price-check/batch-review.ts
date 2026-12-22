import { toRaw } from "vue";
import type { ParsedItem } from "@/parser";
import type { FilterPreset, StatFilter } from "./filters/interfaces";
import { Host } from "../background/IPC";

type Presets = { active: string; presets: FilterPreset[] };
const drafts = new WeakMap<ParsedItem, { league: string; presets: Presets }>();

export function filtersForItem(
  item: ParsedItem,
  league: string,
  create: () => Presets,
) {
  const key = toRaw(item);
  const draft = drafts.get(key);
  if (draft && draft.league === league) return draft.presets;
  const presets = create();
  drafts.set(key, { league, presets });
  return presets;
}

// Undefined means the app left the upper bound unset. An empty string
// means the user explicitly cleared it, including via Clear stat maximums.
export function fillBatchMaximums(
  stats: Pick<StatFilter, "disabled" | "roll">[],
) {
  for (const { disabled, roll } of stats) {
    if (
      disabled ||
      !roll ||
      roll.max !== undefined ||
      typeof roll.min !== "number"
    )
      continue;
    const max = roll.default.max;
    if (Number.isFinite(max) && max >= roll.min) roll.max = max;
  }
}

export function clearMaximums(stats: Pick<StatFilter, "roll">[]) {
  for (const stat of stats) {
    if (stat.roll) stat.roll.max = "";
  }
}

export function editFilters(
  item: ParsedItem,
  event: Pick<MouseEvent, "screenX" | "screenY">,
) {
  Host.selfDispatch({
    name: "MAIN->CLIENT::item-text",
    payload: {
      target: "batch-filters",
      item,
      clipboard: item.rawText,
      position: { x: event.screenX, y: event.screenY },
      focusOverlay: true,
    },
  });
}
