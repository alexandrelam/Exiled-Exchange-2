import { shallowRef, watch } from "vue";
import { parseClipboard, type ParsedItem } from "@/parser";
import { usePoeninja } from "../background/Prices";
import { useLeagues } from "../background/Leagues";
import { getDetailsId } from "../price-check/trends/getDetailsId";
import { liveRun } from "../price-check/batch-live";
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

  const live = shallowRef(true);
  const progress = shallowRef("");
  let controller: AbortController | undefined;
  function stop() {
    controller?.abort();
  }
  watch(selectedId, () => {
    stop();
    rows.value = [];
  });
  function clear() {
    stop();
    selected.value = [];
    rows.value = [];
    error.value = "";
  }

  async function pick(pasted?: string) {
    if (busy.value || progress.value || !selecting.value) return;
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

  async function check() {
    if (busy.value || controller) return;
    const league = selectedId.value;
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
    if (!live.value) return;
    if (!league) {
      error.value = "Select a league before checking live prices.";
      return;
    }
    const missing = rows.value.filter((r) => !r.snapshotHit);
    if (!missing.length) return;
    controller = new AbortController();
    const { signal } = controller;
    const lookup = liveRun(league, signal);
    try {
      for (const [index, row] of missing.entries()) {
        signal.throwIfAborted();
        progress.value = "Live check " + (index + 1) + " of " + missing.length;
        const estimate = await lookup(row.item);
        signal.throwIfAborted();
        rows.value = rows.value.map((r) =>
          r.key === row.key ? { ...r, estimate } : r,
        );
      }
    } catch (reason) {
      if (signal.aborted) {
        if (rows.value.length)
          error.value =
            "Live checks stopped. Remaining rows show snapshot results.";
      } else {
        const message = reason instanceof Error ? reason.message : "";
        error.value =
          "Live checks stopped. " +
          (/rate limit|retry after|too many|429/i.test(message)
            ? "Trade rate limit reached. Wait before checking again."
            : "Trade lookup failed. Check filters or try again later.");
      }
    } finally {
      controller = undefined;
      progress.value = "";
    }
  }
  return {
    rows,
    progress,
    live,
    stop,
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
