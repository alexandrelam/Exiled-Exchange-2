import { beforeEach, expect, it, vi } from "vitest";
import { effectScope } from "vue";
import { setupTests } from "@specs/vitest.setup";
import { init } from "@/assets/data";
import { RareItem, NormalItem } from "../Parser/items";
import { Host } from "@/web/background/IPC";
import { useBatch } from "@/web/overlay/useBatch";
import { highlights, registerBatch } from "@/web/batch";
import { ItemCategory } from "@/parser";
import type { ShortcutAction } from "@ipc/types";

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

it("routes one copy action and preserves existing bindings on conflict", () => {
  const actions: ShortcutAction[] = [
    {
      shortcut: "Ctrl + D",
      action: { type: "copy-item", target: "price-check" },
    },
    { shortcut: "Shift + Space", action: { type: "toggle-overlay" } },
  ];
  for (const key of ["Ctrl + D", "Shift + Space", null, "Ctrl + S", "Ctrl + S"])
    registerBatch(actions, key);
  expect(actions.map((a) => a.shortcut)).toEqual([
    "Ctrl + D",
    "Shift + Space",
    "Ctrl + S",
  ]);
  expect(actions[2].action).toEqual({ type: "copy-item", target: "batch" });
});

it("uses only the cache for IPC scans, groups repeats and clears", () => {
  const scope = effectScope();
  const batch = scope.run(useBatch)!;
  const proxy = vi
    .spyOn(Host, "proxy")
    .mockRejectedValue(new Error("Unexpected network"));
  vi.mocked(fetch).mockClear();
  const send = (clipboard: string, target = "batch") =>
    Host.selfDispatch({
      name: "MAIN->CLIENT::item-text",
      payload: {
        clipboard,
        target,
        position: { x: 0, y: 0 },
        focusOverlay: false,
      },
    });
  try {
    send(RareItem.rawText, "price-check");
    expect(batch.rows.value).toHaveLength(0);
    lookupSnapshot.mockReturnValue({
      league: "Standard",
      primaryValue: 2,
      cachedAt: 1000,
      cx: false,
    });
    send(RareItem.rawText);
    send(RareItem.rawText);
    expect(batch.rows.value[0]).toMatchObject({
      copies: 2,
      estimate: expect.stringContaining("2 div · Base only"),
    });
    expect(batch.rows.value[0].stats.join()).toContain("Physical DPS");
    lookupSnapshot.mockReturnValue(undefined);
    send(NormalItem.rawText);
    expect(batch.rows.value).toHaveLength(2);
    expect(batch.rows.value[0].estimate).toContain("Unpriced");
    expect(proxy).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    batch.clear();
    expect(batch.rows.value).toHaveLength(0);
  } finally {
    proxy.mockRestore();
    scope.stop();
  }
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
