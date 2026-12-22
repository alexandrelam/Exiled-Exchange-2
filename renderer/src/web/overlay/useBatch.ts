import { shallowRef, onScopeDispose } from "vue";
import { parseClipboard } from "@/parser";
import { Host } from "../background/IPC";
import { usePoeninja } from "../background/Prices";
import { useLeagues } from "../background/Leagues";
import { getDetailsId } from "../price-check/trends/getDetailsId";
import { collect, type Row } from "../batch";

export function useBatch() {
  const rows = shallowRef<Row[]>([]);
  const error = shallowRef("");
  const expanded = shallowRef(true);
  const { lookupSnapshot } = usePoeninja();
  const { selectedId } = useLeagues();

  function clear() {
    rows.value = [];
    error.value = "";
  }

  const listener = Host.onEvent("MAIN->CLIENT::item-text", (e) => {
    if (e.target !== "batch") return;
    expanded.value = true;
    error.value = "Could not read this item. Hover an item and try again.";
    try {
      const result = parseClipboard(e.clipboard);
      if (!result.isOk()) return;
      rows.value = collect(
        rows.value,
        result.value,
        selectedId.value ?? "No league",
        (item) => {
          try {
            const query = getDetailsId(item);
            return query ? lookupSnapshot(query) : undefined;
          } catch {
            return undefined;
          }
        },
      );
      error.value = "";
    } catch {
      // Keep previous scans if the clipboard has an unsupported format.
    }
  });
  onScopeDispose(() => listener.abort());
  return { rows, error, expanded, clear };
}
