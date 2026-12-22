import type { ParsedItem } from "@/parser";
import { currencyAmount } from "../batch";
import { AppConfig } from "../Config";
import type { PriceCheckWidget } from "../overlay/interfaces";
import { fillBatchMaximums, filtersForItem } from "./batch-review";
import { createPresets } from "./filters/create-presets";
import { apiToSatisfySearch, RATE_LIMIT_RULES } from "./trade/common";
import { RateLimiter } from "./trade/RateLimiter";
import {
  createTradeRequest,
  requestTradeResultList,
  requestResults,
} from "./trade/pathofexile-trade";
import {
  createTradeRequest as bulkRequest,
  execBulkSearch,
} from "./trade/pathofexile-bulk";

type Offer = { amount: number; currency: string; seller: string };

export function summarize(offers: Offer[]) {
  const sellers = new Set<string>();
  const sample: string[] = [];
  for (const { amount, currency, seller } of offers) {
    if (
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !currency ||
      currency === "no price" ||
      sellers.has(seller)
    )
      continue;
    sellers.add(seller);
    sample.push(currencyAmount(amount, currency));
    if (sample.length === 3) break;
  }
  return sample.length
    ? "Live asks (each) · " + sample.join(" / ")
    : "No priced matches · Try editing filters";
}

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, ms);
    function cancel() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", cancel, { once: true });
  });
}

// One run per explicit Check batch. Existing trade helpers also apply their
// shared cache and dynamic limits, including concurrent manual checks.
export function liveRun(league: string, signal: AbortSignal) {
  const results = new Map<string, string>();
  let nextStart = 0;
  return async (item: ParsedItem) => {
    signal.throwIfAborted();
    if (item.isUnidentified && item.rarity === "Unique" && !item.info.unique)
      return "Identify this unique before searching";
    const config = AppConfig();
    const widget = AppConfig<PriceCheckWidget>("price-check")!;
    const draft = filtersForItem(item, league, () =>
      createPresets(item, {
        league,
        collapseListings: widget.collapseListings,
        activateStockFilter: widget.activateStockFilter,
        searchStatRange: widget.searchStatRange,
        useEn:
          (config.language === "cmn-Hant" && config.realm === "pc-ggg") ||
          config.preferredTradeSite === "www",
        currency: widget.defaultCurrency,
        listingType: widget.listingType,
        defaultAllSelected: widget.defaultAllSelected,
      }),
    );
    const preset = draft.presets.find((p) => p.id === draft.active)!;
    const { stats } = preset;
    fillBatchMaximums(stats);
    const filters = {
      ...preset.filters,
      trade: { ...preset.filters.trade, league },
    };
    const bulk = apiToSatisfySearch(item, stats, filters) === "bulk";
    const have = ["exalted", "chaos", "divine"].filter(
      (tag) => tag !== item.info.tradeTag,
    );
    if (bulk) filters.trade.listingType = "online";
    const body = bulk ? undefined : createTradeRequest(filters, stats, item);
    const key = JSON.stringify([
      bulk,
      body ?? bulkRequest(filters, item, have),
    ]);
    const previous = results.get(key);
    if (previous) return previous;

    const limits = bulk
      ? [RATE_LIMIT_RULES.EXCHANGE]
      : [RATE_LIMIT_RULES.SEARCH, RATE_LIMIT_RULES.FETCH];
    const wait = Math.max(
      nextStart - Date.now(),
      ...limits.map((r) => RateLimiter.estimateTime(1, r)),
    );
    if (wait > 0) await delay(wait + 100, signal);
    signal.throwIfAborted();
    nextStart = Date.now() + 2000;
    const opts = { accountName: config.accountName };
    const offers: Offer[] = [];
    if (body) {
      const search = await requestTradeResultList(body, league);
      signal.throwIfAborted();
      if (search.result.length) {
        const listings = await requestResults(
          search.id,
          search.result.slice(0, 10),
          opts,
        );
        for (const listing of listings) {
          if (!listing.isMine && !listing.gone)
            offers.push({
              amount: listing.priceAmount,
              currency: listing.priceCurrency,
              seller: listing.accountName,
            });
        }
      }
    } else {
      const groups = await execBulkSearch(item, filters, have, opts);
      for (const group of groups) {
        if (!group) continue;
        for (const listing of group.listed) {
          if (!listing.isMine && listing.stock > 0)
            offers.push({
              amount: listing.exchangeAmount / listing.itemAmount,
              currency: group.haveTag,
              seller: listing.accountName,
            });
        }
      }
    }
    const noStats =
      body &&
      !stats.some((stat) => !stat.disabled) &&
      (item.rarity === "Magic" || item.rarity === "Rare");
    const label =
      summarize(offers) + (noStats ? " · No stat filters enabled" : "");
    results.set(key, label);
    return label;
  };
}
