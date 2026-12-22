import type { ShortcutAction } from "@ipc/types";
import type { ParsedItem } from "@/parser";
import { WEAPON, ItemCategory } from "@/parser/meta";

export function registerBatch(
  actions: ShortcutAction[],
  shortcut: string | null,
) {
  if (shortcut && !actions.some((a) => a.shortcut === shortcut)) {
    actions.push({ shortcut, action: { type: "copy-item", target: "batch" } });
  }
}

export function highlights(item: ParsedItem) {
  const stats: string[] = [];
  const add = (name: string, value?: number) => {
    if (value) stats.push(name + " " + Number(value.toFixed(2)));
  };
  const weapon = item.category && WEAPON.has(item.category);
  if (weapon || item.weaponAS) {
    if (item.weaponAS) {
      add("Physical DPS", (item.weaponPHYSICAL ?? 0) * item.weaponAS);
      add("Elemental DPS", (item.weaponELEMENTAL ?? 0) * item.weaponAS);
      add("Chaos DPS", (item.weaponCHAOS ?? 0) * item.weaponAS);
      add("APS", item.weaponAS);
    }
    add("Crit %", item.weaponCRIT);
    add("Spirit", item.weaponSPIRIT);
  } else {
    add("Armour", item.armourAR);
    add("Evasion", item.armourEV);
    add("Energy shield", item.armourES);
    add("Block %", item.armourBLOCK);
  }
  const relevant =
    weapon || item.category === ItemCategory.Quiver
      ? /skill levels?|level of .*skills|damage|cast speed|attack speed|critical|projectile/i
      : /to maximum (life|mana)|to .*resistances?|movement speed|spirit|rarity of items|to (strength|dexterity|intelligence)/i;
  const totals = new Map<string, number>();
  for (const { stat, sources } of item.statsByType) {
    if (!relevant.test(stat.ref) || stat.ref.split("#").length !== 2) continue;
    for (const { contributes } of sources) {
      if (contributes)
        totals.set(stat.ref, (totals.get(stat.ref) ?? 0) + contributes.value);
    }
  }
  for (const [ref, value] of totals)
    stats.push(ref.replace("#", String(value)));
  return stats;
}

export type Snapshot = {
  primaryValue: number;
  cachedAt: number;
  league: string;
  cx: boolean;
};
export type Row = {
  key: string;
  name: string;
  stats: string[];
  estimate: string;
  copies: number;
};

export function collect(
  rows: Row[],
  item: ParsedItem,
  league: string,
  lookup: (item: ParsedItem) => Snapshot | undefined,
) {
  const key = JSON.stringify([league, item.rawText.trim()]);
  const previous = rows.find((r) => r.key === key);
  const count = item.stackSize?.value ?? 1;
  const name = item.info.name + (count > 1 ? " × " + count : "");
  let estimate = "Unpriced · No reliable cached match";
  const price =
    item.isUnidentified && item.rarity === "Unique" ? undefined : lookup(item);
  if (
    price &&
    price.league === league &&
    Number.isFinite(price.primaryValue) &&
    price.primaryValue > 0 &&
    price.cachedAt
  ) {
    const value = Number((price.primaryValue * count).toPrecision(4));
    const scope =
      item.rarity === "Rare" || item.rarity === "Magic"
        ? "Base only · low confidence"
        : price.cx
          ? "Exchange estimate"
          : "Variant estimate · low confidence";
    estimate =
      "≈ " +
      value +
      " div · " +
      scope +
      " · poe.ninja cached " +
      new Date(price.cachedAt).toLocaleString();
  }
  const row = {
    key,
    name: name + " · " + league,
    stats: highlights(item),
    estimate,
    copies: (previous?.copies ?? 0) + 1,
  };
  return [row, ...rows.filter((r) => r.key !== key)];
}
