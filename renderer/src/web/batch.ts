import type { ParsedItem } from "@/parser";
import { WEAPON, ItemCategory } from "@/parser/meta";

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
  pair?: { currency: string; rate: number };
  units?: { name: string; value: number }[];
  primaryValue: number;
  cachedAt: number;
  league: string;
  cx: boolean;
};
export type Row = {
  item: ParsedItem;
  key: string;
  name: string;
  stats: string[];
  estimate: string;
  snapshotHit: boolean;
  copies: number;
};

const currencyNames = new Map(
  Object.entries({
    transmute: "Orb of Transmutation",
    regal: "Regal Orb",
    exalted: "Exalted Orb",
    chaos: "Chaos Orb",
    divine: "Divine Orb",
    div: "Divine Orb",
    alch: "Orb of Alchemy",
    aug: "Orb of Augmentation",
    vaal: "Vaal Orb",
  }),
);

export function currencyAmount(amount: number, currency: string) {
  const value = Number(amount.toPrecision(4));
  const name = currencyNames.get(currency) ?? currency;
  return value + " " + (value === 1 ? name : name.replace(/\bOrb\b/, "Orbs"));
}

export function snapshotAmount(price: Snapshot, count: number) {
  const pair = price.pair;
  // maxVolumeRate is the number of items bought for one currency unit.
  const quoted =
    pair && pair.currency && Number.isFinite(pair.rate) && pair.rate > 0
      ? {
          amount: count / pair.rate,
          name: currencyNames.get(pair.currency) ?? pair.currency,
        }
      : undefined;
  if (quoted && quoted.amount >= 1)
    return currencyAmount(quoted.amount, quoted.name);
  const total = price.primaryValue * count;
  const units = price.units ?? [];
  const unit = units.find((u) => u.value <= total) ?? units[units.length - 1];
  if (!unit)
    return quoted
      ? currencyAmount(quoted.amount, quoted.name)
      : currencyAmount(total, "divine");
  const equivalent = currencyAmount(total / unit.value, unit.name);
  return quoted && quoted.name !== unit.name
    ? equivalent +
        " equivalent (" +
        currencyAmount(quoted.amount, quoted.name) +
        ")"
    : equivalent;
}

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
  let snapshotHit = false;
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
    snapshotHit = true;
    const value = snapshotAmount(price, count);
    const scope =
      item.rarity === "Rare" || item.rarity === "Magic"
        ? "Base only · low confidence"
        : price.cx
          ? "Exchange estimate"
          : "Variant estimate · low confidence";
    estimate =
      "≈ " +
      value +
      " · " +
      scope +
      " · poe.ninja cached " +
      new Date(price.cachedAt).toLocaleString();
  }
  const row = {
    item,
    key,
    name: name + " · " + league,
    stats: highlights(item),
    estimate,
    snapshotHit,
    copies: (previous?.copies ?? 0) + 1,
  };
  return [row, ...rows.filter((r) => r.key !== key)];
}
