import { beforeEach, expect, it, vi } from "vitest";

import { setupTests } from "@specs/vitest.setup";
import { init } from "@/assets/data";
import { RareItem, NormalItem } from "../Parser/items";
import { Host } from "@/web/background/IPC";
import { useBatch } from "@/web/overlay/useBatch";
import { parseClipboard } from "@/parser";
import { reactive } from "vue";
import { createTestCreateOptions } from "@specs/helper";
import { createPresets } from "@/web/price-check/filters/create-presets";
import {
  clearMaximums,
  filtersForItem,
  editFilters,
} from "@/web/price-check/batch-review";
import { highlights } from "@/web/batch";
import { ItemCategory } from "@/parser";

vi.unmock("@/web/background/IPC");
const lookupSnapshot = vi.hoisted(() => vi.fn());
vi.mock("@/web/background/Prices", () => ({
  usePoeninja: () => ({ lookupSnapshot }),
}));
vi.mock("@/web/background/Leagues", () => ({
  useLeagues: () => ({ selectedId: { value: "Standard" } }),
}));

beforeEach(async () => {
  setupTests();
  await init("en");
});

it("copies once per selection, toggles repeats and only prices on Check batch", async () => {
  const batch = useBatch();
  const copy = vi.fn().mockResolvedValue(RareItem.rawText);
  vi.stubGlobal("window", { copyBatchItem: copy });
  const proxy = vi
    .spyOn(Host, "proxy")
    .mockRejectedValue(new Error("Unexpected network"));
  vi.mocked(fetch).mockClear();
  try {
    await batch.pick();
    expect(copy).not.toHaveBeenCalled();
    batch.selecting.value = true;
    await Promise.all([batch.pick(), batch.pick()]);
    expect(copy).toHaveBeenCalledTimes(1);
    expect(batch.selected.value).toHaveLength(1);
    await batch.pick();
    expect(batch.selected.value).toHaveLength(0);
    await batch.pick();
    copy.mockResolvedValueOnce(NormalItem.rawText);
    await batch.pick();
    copy.mockResolvedValueOnce("");
    await batch.pick();
    expect(batch.error.value).toContain("No item copied");
    expect(batch.selected.value).toHaveLength(2);
    expect(lookupSnapshot).not.toHaveBeenCalled();
    lookupSnapshot.mockReturnValueOnce({
      league: "Standard",
      primaryValue: 2,
      cachedAt: 1000,
      cx: false,
    });
    batch.check();
    expect(batch.selecting.value).toBe(false);
    expect(batch.rows.value[1].estimate).toContain("2 div · Base only");
    expect(batch.rows.value[1].stats.join()).toContain("Physical DPS");
    expect(batch.rows.value[0].estimate).toContain("Unpriced");
    expect(proxy).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    batch.clear();
    expect(batch.rows.value).toHaveLength(0);
    expect(batch.selected.value).toHaveLength(0);
  } finally {
    proxy.mockRestore();
    vi.unstubAllGlobals();
  }
});

it("reports native failures and supports explicit paste without sending another copy", async () => {
  const batch = useBatch();
  batch.selecting.value = true;
  const copy = vi.fn().mockResolvedValue({ error: "Pointer moved" });
  vi.stubGlobal("window", { copyBatchItem: copy });
  try {
    await batch.pick();
    expect(batch.error.value).toBe("Pointer moved");
    await batch.pick(NormalItem.rawText);
    expect(batch.error.value).toBe("");
    expect(batch.selected.value).toHaveLength(1);
    expect(copy).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("opens only the requested item in manual review without sending a trade search", () => {
  const item = parseClipboard(RareItem.rawText)._unsafeUnwrap();
  const receive = vi.fn();
  const listener = Host.onEvent("MAIN->CLIENT::item-text", receive);
  vi.mocked(fetch).mockClear();
  try {
    editFilters(item, { screenX: 10, screenY: 20 });
    expect(receive).toHaveBeenCalledWith(
      expect.objectContaining({
        target: "batch-filters",
        item,
        focusOverlay: true,
      }),
    );
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    listener.abort();
  }
});

it("retains minimums and keeps separate filter drafts for each item and league", () => {
  const item = parseClipboard(RareItem.rawText)._unsafeUnwrap();
  const create = () => createPresets(item, createTestCreateOptions());
  const draft = filtersForItem(item, "Standard", create);
  const stats = draft.presets[0].stats;
  const stat = stats.find((s) => s.roll)!;
  stat.disabled = false;
  stat.roll!.min = 17;
  stat.roll!.max = 29;
  clearMaximums(stats);
  expect(stat.roll!.min).toBe(17);
  expect(stat.roll!.max).toBe("");
  expect(stat.disabled).toBe(false);
  expect(filtersForItem(reactive(item), "Standard", create)).toBe(draft);
  expect(filtersForItem({ ...item }, "Standard", create)).not.toBe(draft);
  expect(filtersForItem(item, "Other", create)).not.toBe(draft);
});

it("shows only present armour defences and relevant rolls", () => {
  const item = {
    ...NormalItem,
    category: ItemCategory.BodyArmour,
    armourAR: 300,
    armourES: 100,
    weaponAS: undefined,
    statsByType: [
      "# to maximum Life",
      "#% to Fire Resistance",
      "#% increased Spell Damage",
    ].map((ref) => ({
      stat: { ref },
      sources: [{ contributes: { value: 20 } }],
    })),
  };
  expect(highlights(item as unknown as typeof NormalItem)).toEqual([
    "Armour 300",
    "Energy shield 100",
    "20 to maximum Life",
    "20% to Fire Resistance",
  ]);
});
