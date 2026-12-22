import { shallowRef } from "vue";
import { parseClipboard, type ParsedItem } from "@/parser";
import { usePoeninja } from "../background/Prices";
import { useLeagues } from "../background/Leagues";
import { getDetailsId } from "../price-check/trends/getDetailsId";
import { collect, type Row } from "../batch";

declare global {
  interface Window {
    copyBatchItem?: () => Promise<string | { error: string }>;
  }
}

export function useBatch() {
  const rows = shallowRef<Row[]>([]);
  const selected = shallowRef<ParsedItem[]>([]);
  const error = shallowRef("");
  const busy = shallowRef(false);
  const selecting = shallowRef(false);
  const expanded = shallowRef(false);
  const { lookupSnapshot } = usePoeninja();
  const { selectedId } = useLeagues();

  function clear() {
    selected.value = [];
    rows.value = [];
    error.value = "";
  }

  async function pick(pasted?: string) {
    if (busy.value || !selecting.value) return;
    busy.value = true;
    error.value = "";
    try {
      const text = pasted ?? (await window.copyBatchItem?.());
      if (typeof text === "object") {
        error.value = text.error;
        return;
      }
      if (!text) {
        error.value =
          "No item copied. Use a single click without holding any modifier keys.";
        return;
      }
      const result = parseClipboard(text);
      if (!result.isOk()) {
        error.value = "Item text received but could not be parsed.";
        return;
      }
      const existing = selected.value.find(
        (i) => i.rawText.trim() === result.value.rawText.trim(),
      );
      selected.value = existing
        ? selected.value.filter((i) => i !== existing)
        : [...selected.value, result.value];
      rows.value = [];
    } catch {
      error.value = "Unable to read item. Try again.";
    } finally {
      busy.value = false;
    }
  }

  function check() {
    if (busy.value) return;
    selecting.value = false;
    expanded.value = true;
    error.value = "";
    rows.value = selected.value.reduce<Row[]>(
      (previous, current) =>
        collect(previous, current, selectedId.value ?? "No league", (item) => {
          try {
            const query = getDetailsId(item);
            return query ? lookupSnapshot(query) : undefined;
          } catch {
            return undefined;
          }
        }),
      [],
    );
  }
  return {
    rows,
    selected,
    selecting,
    busy,
    error,
    expanded,
    clear,
    pick,
    check,
  };
}
