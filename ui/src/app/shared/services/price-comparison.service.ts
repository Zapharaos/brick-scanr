import {inject, Injectable} from '@angular/core';
import {catchError, from, map, mergeMap, Observable, of, toArray} from 'rxjs';
import {BrickowlPrice, BrickowlQuery, MarketplaceService, SetBrick, UtilsPrice, UtilsStatus} from '@core/api';
import {LocaleService} from '@core/services/locale.service';
import {BrickFilter, BrickUtils} from '@shared/utils/brick';
import {PriceUtils} from '@shared/utils/price';

/** `new` and `used` are the average prices of the Brick Owl lots. On equal prices, the first source is the cheapest. */
export const PRICE_SOURCES = ['lego', 'new', 'used'] as const;
export type PriceSource = typeof PRICE_SOURCES[number];

/** Price of one unit at a source, or total of a source. An unknown amount is undefined, never 0. */
export interface Offer {
  amount?: number;
  currency?: string;
  /** Converted from another currency. */
  approximate?: boolean;
  /** Undefined when it is not known. */
  inStock?: boolean;
}

export interface Comparison {
  offers: Record<PriceSource, Offer>;
  cheapest?: PriceSource;
  /** Brick Owl page of the item, to link wherever its prices show. */
  url?: string;
}

export interface SourceTotal extends Offer {
  source: PriceSource;
  /** Lines without a price. */
  missing: number;
  /** Lines left out of the total because their price is in another currency. */
  otherCurrency: number;
}

/** Brick Owl prices of a list of items. */
export interface Market {
  currency: string;
  approximate: boolean;
  /** Oldest date of the prices. */
  date?: string;
  /** By type and ID, see `queryKey`. */
  prices: Map<string, BrickowlPrice>;
  /** Value of one unit of `currency` in the other known ones. */
  rates?: Record<string, number>;
}

/** Recorded average prices of a list of items, one per date: null when there is none. */
export interface PriceHistory {
  currency: string;
  /** YYYY-MM-DD, every day from the first to the last one. */
  dates: string[];
  /** By type and ID, see `queryKey`. */
  prices: Map<string, { new?: (number | null)[]; used?: (number | null)[] }>;
  /** Dates when the server recorded nothing, by type of item. */
  missed?: Record<string, string[]>;
}

export interface OfferFilters {
  availability: BrickFilter;
  source: 'all' | 'lego' | 'brickowl';
  condition: 'all' | 'new' | 'used';
  min?: number | null;
  max?: number | null;
}

const MAX_ITEMS = 1000; // per request

/** Like the server, which refuses a whole request for a single other ID. */
const VALID_ID = /^[\x20-\x7e]{1,32}$/;

export const queryKey = ({type, id}: BrickowlQuery) => `${type}:${id}`;

/** Items that the server accepts, each one once. */
export const distinctQueries = (queries: BrickowlQuery[]): BrickowlQuery[] =>
  [...new Map(queries.filter(({id}) => VALID_ID.test(id ?? '')).map(query => [queryKey(query), query])).values()];

/** Elements of a part, the main one first. */
export function partQueries(brick: SetBrick): BrickowlQuery[] {
  return BrickUtils.getElementIds(brick).map(id => ({type: 'part', id}));
}

export function legoOffer(price?: UtilsPrice, status?: UtilsStatus): Offer {
  const inStock = status === UtilsStatus.StatusAvailable ? true : status === UtilsStatus.StatusOutOfStock ? false : undefined;
  return PriceUtils.hasPrice(price) ? {amount: price!.cent_amount! / 100, currency: price!.currency_code, inStock} : {inStock};
}

/**
 * Compares the prices of an item in the given currency: the others are kept, but never win, like those known to be out of stock.
 * The export compares them in the same way: see comparison.go
 */
export function comparePrices(lego: Offer, queries: BrickowlQuery[], market: Market, currency: string): Comparison {
  const known = queries.map(query => market.prices.get(queryKey(query))).filter(price => price !== undefined);
  const price = known.find(({avg_new, avg_used}) => avg_new !== undefined || avg_used !== undefined) ?? known[0];
  const offer = (amount?: number, lots?: number): Offer =>
    ({amount, currency: market.currency, approximate: market.approximate, inStock: lots === undefined ? undefined : lots > 0});
  const offers = {lego, new: offer(price?.avg_new, price?.lots_new), used: offer(price?.avg_used, price?.lots_used)};

  let cheapest: PriceSource | undefined;
  for (const source of PRICE_SOURCES) {
    const {amount, currency: offered, inStock} = offers[source];
    if (amount !== undefined && inStock !== false && offered === currency && (!cheapest || amount < offers[cheapest].amount!)) {
      cheapest = source;
    }
  }
  return {offers, cheapest, url: price?.url};
}

/** Quantity x unit price of all the lines for each source, in the given currency only. */
export function totalBySource(lines: { quantity?: number; comparison: Comparison }[], currency: string): SourceTotal[] {
  return PRICE_SOURCES.map(source => {
    const total: SourceTotal = {source, missing: 0, otherCurrency: 0};
    for (const {quantity, comparison} of lines) {
      const {amount, currency: offered, approximate} = comparison.offers[source];
      if (amount === undefined) {
        total.missing++;
      } else if (offered !== currency) {
        total.otherCurrency++;
      } else {
        Object.assign(total, {amount: (total.amount ?? 0) + amount * (quantity ?? 0), currency, approximate});
      }
    }
    if (total.amount !== undefined) {
      total.amount = Math.round(total.amount * 10_000) / 10_000; // drops the noise of the additions
    }
    return total;
  });
}

/** Amount as the pages show it, see `PriceUtils.formatMarketplacePrice`. */
function displayed(amount: number): number {
  const precise = Math.round(amount * 10_000);
  return amount < 0.1 ? precise / 10_000 : Math.round(precise / 100) / 100;
}

/**
 * Source and condition choose the prices to look at. A line matches when one of them is in the price range and,
 * for `available`, in stock. `missing` keeps the lines without any of these prices, whatever the price range.
 */
export function matchesFilters({offers}: Comparison, filters: OfferFilters, currency: string): boolean {
  const {availability, source, condition, min, max} = filters;
  const chosen = PRICE_SOURCES
    .filter(offered => source === 'all' || (source === 'lego') === (offered === 'lego'))
    .filter(offered => condition === 'all' || condition === (offered === 'lego' ? 'new' : offered))
    .map(offered => offers[offered]);
  if (availability === 'missing') {
    return chosen.every(({amount}) => amount === undefined);
  }

  const ranged = min != null || max != null;
  if (availability === 'all' && source === 'all' && condition === 'all' && !ranged) {
    return true;
  }
  return chosen.some(offer => (availability !== 'available' || offer.inStock)
    && (offer.amount !== undefined || (availability === 'available' && !ranged))
    && (!ranged || (offer.currency === currency && displayed(offer.amount!) >= (min ?? 0) && displayed(offer.amount!) <= (max ?? Infinity))));
}

@Injectable({
  providedIn: 'root'
})
export class PriceComparisonService {
  private readonly api = inject(MarketplaceService);
  private readonly localeService = inject(LocaleService);

  /** Whether the server has marketplace prices, asked without telling it any item of the user. */
  isAvailable(): Observable<boolean> {
    return this.api.fetchMarketplacePrices({items: [{type: 'set', id: '0'}, {type: 'part', id: '0'}]}).pipe(
      map(({available}) => !!available),
      catchError(() => of(false)),
    );
  }

  /** Prices of the items, undefined when the server has none or could not answer. */
  load(queries: BrickowlQuery[]): Observable<Market | undefined> {
    return this.request(queries, items => this.api.fetchMarketplacePrices({items})).pipe(
      map(available => {
        const [first] = available;
        if (!first) {
          return undefined;
        }
        const known = available.flatMap(({prices}) => prices ?? []).filter(({url}) => url);
        return {
          currency: first.currency!,
          approximate: !!first.approximate,
          date: known.map(({date}) => date).sort()[0],
          prices: new Map(known.map(price => [queryKey(price), price])),
          rates: first.rates,
        };
      }),
    );
  }

  /** Recorded prices of the items, undefined when the server has none or could not answer. */
  loadHistory(queries: BrickowlQuery[]): Observable<PriceHistory | undefined> {
    return this.request(queries, items => this.api.fetchMarketplaceHistory({items})).pipe(
      map(available => {
        const [first] = available;
        // A new day may be recorded between two answers: their prices would then not be on the same dates
        return first?.dates?.length && available.every(({dates}) => dates?.length === first.dates!.length && dates[0] === first.dates![0]) ? {
          currency: first.currency!,
          dates: first.dates,
          prices: new Map(available.flatMap(({items}) => items ?? []).map(item => [queryKey(item), item])),
          missed: first.missed,
        } : undefined;
      }),
    );
  }

  /** Answers that have prices, by 1000 items at most. Empty when one of them failed. */
  private request<T extends { available?: boolean; currency?: string }>(
    queries: BrickowlQuery[], call: (items: BrickowlQuery[]) => Observable<T>): Observable<T[]> {
    const items = distinctQueries(queries);
    const chunks = Array.from({length: Math.ceil(items.length / MAX_ITEMS)},
      (_, i) => items.slice(i * MAX_ITEMS, (i + 1) * MAX_ITEMS));
    // 2 at a time, as many as the server allows for the histories
    return from(chunks).pipe(
      mergeMap(call, 2),
      toArray(),
      map(responses => {
        const available = responses.filter(response => response.available);
        // The rates may change between two answers: their amounts could then not be added
        return available.some(({currency}) => currency !== available[0].currency) ? [] : available;
      }),
      catchError(() => of([])),
    );
  }

  /** Undefined when the amount is unknown. */
  format({amount, currency, approximate}: Offer, signDisplay?: 'exceptZero'): string | undefined {
    return amount === undefined ? undefined
      : (approximate ? '≈\u00a0' : '') + PriceUtils.formatMarketplacePrice(amount, currency!, this.localeService.getXLocale(), signDisplay);
  }
}
