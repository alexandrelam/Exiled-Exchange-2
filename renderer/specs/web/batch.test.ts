import { beforeEach, expect, it, vi } from "vitest";

import { setupTests } from "@specs/vitest.setup";
import { init } from "@/assets/data";
import { RareItem, NormalItem } from "../Parser/items";
import { Host } from "@/web/background/IPC";
import { useBatch } from "@/web/overlay/useBatch";
import { parseClipboard } from "@/parser";
import { reactive, ref } from "vue";
import { createTestCreateOptions } from "@specs/helper";
import { createPresets } from "@/web/price-check/filters/create-presets";
import {
  fillBatchMaximums,
  clearMaximums,
  filtersForItem,
  editFilters,
} from "@/web/price-check/batch-review";
import { highlights, snapshotAmount } from "@/web/batch";
import { ItemCategory } from "@/parser";

import { summarize } from "@/web/price-check/batch-live";
const { search, fetchListings, bulk } = vi.hoisted(() => ({
  search: vi.fn(),
  fetchListings: vi.fn(),
  bulk: vi.fn(),
}));
vi.mock(
  "@/web/price-check/trade/pathofexile-trade",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("@/web/price-check/trade/pathofexile-trade")
    >()),
    requestTradeResultList: search,
    requestResults: fetchListings,
  }),
);
vi.mock("@/web/price-check/trade/pathofexile-bulk", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/web/price-check/trade/pathofexile-bulk")
  >()),
  execBulkSearch: bulk,
}));
vi.unmock("@/web/background/IPC");
const lookupSnapshot = vi.hoisted(() => vi.fn());
vi.mock("@/web/background/Prices", () => ({
  usePoeninja: () => ({ lookupSnapshot }),
}));
vi.mock("@/web/background/Leagues", () => ({
  useLeagues: () => ({ selectedId: ref("Standard") }),
}));

beforeEach(async () => {
  vi.clearAllMocks();
  lookupSnapshot.mockReset();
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
    batch.live.value = false;
    await batch.check();
    expect(batch.selecting.value).toBe(false);
    expect(batch.rows.value[1].estimate).toContain("2 Divine Orbs · Base only");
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

it("adds upper bounds only to active ranges and preserves user edits", () => {
  const make = (
    min: number,
    max: number | "" | undefined,
    disabled = false,
  ) => ({
    disabled,
    roll: {
      value: 100,
      min,
      max,
      default: { min: 90, max: 110 },
      dp: false,
      isNegated: false,
    },
  });
  const stats = [
    make(90, undefined),
    make(90, undefined, true),
    make(90, 105),
    make(90, ""),
    make(120, undefined),
  ];
  fillBatchMaximums(stats);
  expect(stats.map((s) => s.roll.max)).toEqual([
    110,
    undefined,
    105,
    "",
    undefined,
  ]);
  expect(stats[1].disabled).toBe(true);
  clearMaximums(stats);
  fillBatchMaximums(stats);
  expect(stats[0].roll).toMatchObject({ min: 90, max: "" });
});

it("passes both bounds into the batch trade request and honors clearing", async () => {
  const batch = useBatch();
  const item = parseClipboard(RareItem.rawText)._unsafeUnwrap();
  const draft = filtersForItem(item, "Standard", () =>
    createPresets(item, createTestCreateOptions()),
  );
  const stats = draft.presets.find((p) => p.id === draft.active)!.stats;
  const source = stats.find((s) => s.roll)!;
  stats.splice(0, stats.length, {
    ...source,
    disabled: false,
    tradeId: ["item.armour"],
    roll: {
      ...source.roll!,
      min: 90,
      max: undefined,
      default: { min: 90, max: 110 },
    },
  });
  batch.selected.value = [item];
  search
    .mockResolvedValueOnce({ id: "a", result: [] })
    .mockResolvedValueOnce({ id: "b", result: [] });
  await batch.check();
  const range = (i: number) =>
    JSON.parse(JSON.stringify(search.mock.calls[i][0])).query.filters
      .equipment_filters.filters.ar;
  expect(range(0)).toEqual({ min: 90, max: 110 });
  clearMaximums(stats);
  await batch.check();
  expect(range(1)).toEqual({ min: 90 });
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

it("checks misses only and shares the same live search across identical filters", async () => {
  const batch = useBatch();
  const item = parseClipboard(RareItem.rawText)._unsafeUnwrap();
  batch.selected.value = [
    parseClipboard(NormalItem.rawText)._unsafeUnwrap(),
    item,
    { ...item, rawText: item.rawText + " note" },
  ];
  lookupSnapshot.mockReturnValueOnce({
    league: "Standard",
    primaryValue: 2,
    cachedAt: 1000,
    cx: false,
  });
  search.mockResolvedValueOnce({
    id: "search",
    result: Array.from({ length: 20 }, (_, i) => String(i)),
  });
  fetchListings.mockResolvedValueOnce([
    { priceAmount: 3, priceCurrency: "exalted", accountName: "one" },
  ]);
  await batch.check();
  expect(batch.error.value).toBe("");
  expect(search).toHaveBeenCalledTimes(1);
  expect(fetchListings).toHaveBeenCalledTimes(1);
  expect(fetchListings.mock.calls[0][1]).toHaveLength(10);
  expect(batch.rows.value[2].snapshotHit).toBe(true);
  expect(batch.rows.value[0].estimate).toContain("3 Exalted Orbs");
  expect(batch.rows.value[1].estimate).toContain("3 Exalted Orbs");
});

it("stops a pending run before fetching listings", async () => {
  const batch = useBatch();
  batch.selected.value = [parseClipboard(RareItem.rawText)._unsafeUnwrap()];
  search.mockResolvedValueOnce({ id: "search", result: ["one"] });
  const run = batch.check();
  batch.stop();
  await run;
  expect(search).toHaveBeenCalledTimes(1);
  expect(fetchListings).not.toHaveBeenCalled();
  expect(batch.progress.value).toBe("");
});

it("halts on a rate limit without trying the next item", async () => {
  const batch = useBatch();
  batch.selected.value = [
    parseClipboard(NormalItem.rawText)._unsafeUnwrap(),
    parseClipboard(RareItem.rawText)._unsafeUnwrap(),
  ];
  search.mockRejectedValueOnce(new Error("429"));
  await batch.check();
  expect(search).toHaveBeenCalledTimes(1);
  expect(batch.error.value).toContain("rate limit");
  expect(fetchListings).not.toHaveBeenCalled();
});

it("does not fetch listings when the search has no results", async () => {
  const batch = useBatch();
  batch.selected.value = [parseClipboard(RareItem.rawText)._unsafeUnwrap()];
  search.mockResolvedValueOnce({ id: "empty", result: [] });
  await batch.check();
  expect(fetchListings).not.toHaveBeenCalled();
  expect(batch.rows.value[0].estimate).toContain("No priced matches");
});

it("uses per-unit prices for bulk offers", async () => {
  const batch = useBatch();
  const item = parseClipboard(NormalItem.rawText)._unsafeUnwrap();
  batch.selected.value = [
    { ...item, info: { ...item.info, tradeTag: "test-tag" }, statsByType: [] },
  ];
  bulk.mockResolvedValueOnce([
    {
      haveTag: "exalted",
      listed: [
        { accountName: "one", itemAmount: 2, exchangeAmount: 5, stock: 10 },
      ],
    },
  ]);
  await batch.check();
  expect(bulk).toHaveBeenCalledTimes(1);
  expect(search).not.toHaveBeenCalled();
  expect(batch.rows.value[0].estimate).toContain("2.5 Exalted Orbs");
});

it("keeps live listing denominations even for inexpensive orbs", () => {
  expect(
    summarize(
      ["transmute", "regal", "divine"].map((currency, i) => ({
        seller: currency,
        amount: i + 1,
        currency,
      })),
    ),
  ).toBe(
    "Live asks (each) · 1 Orb of Transmutation / 2 Regal Orbs / 3 Divine Orbs",
  );
});

it("uses the exchange pair and scales cheaper equivalents by stack size", () => {
  const price = {
    league: "Standard",
    cachedAt: 1,
    cx: true,
    primaryValue: 0.002,
    pair: { currency: "chaos", rate: 10 },
    units: [
      { name: "Regal Orb", value: 0.004 },
      { name: "Orb of Transmutation", value: 0.001 },
    ],
  };
  expect(snapshotAmount(price, 1)).toBe(
    "2 Orbs of Transmutation equivalent (0.1 Chaos Orbs)",
  );
  expect(snapshotAmount(price, 3)).toBe(
    "1.5 Regal Orbs equivalent (0.3 Chaos Orbs)",
  );
  expect(snapshotAmount(price, 20)).toBe("2 Chaos Orbs");
  expect(snapshotAmount({ ...price, pair: undefined }, 3)).toBe(
    "1.5 Regal Orbs",
  );
  expect(
    snapshotAmount(
      { ...price, pair: { currency: "chaos", rate: 0 }, units: [] },
      1,
    ),
  ).toBe("0.002 Divine Orbs");
});

it("omits duplicate sellers and invalid prices", () => {
  expect(
    summarize(
      [1, 2, 0, 4].map((amount, i) => ({
        amount,
        currency: "exalted",
        seller: i < 2 ? "same" : String(i),
      })),
    ),
  ).toBe("Live asks (each) · 1 Exalted Orb / 4 Exalted Orbs");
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
