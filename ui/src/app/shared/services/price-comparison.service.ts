import {inject, Injectable} from '@angular/core';
import {catchError, forkJoin, map, Observable, of} from 'rxjs';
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
  /** Lines that the total does not include. */
  missing: number;
}

/** Brick Owl prices of a list of items. */
export interface Market {
  currency: string;
  approximate: boolean;
  /** Oldest date of the prices. */
  date?: string;
  /** By type and ID, see `queryKey`. */
  prices: Map<string, BrickowlPrice>;
}

export interface OfferFilters {
  availability: BrickFilter;
  source: 'all' | 'lego' | 'brickowl';
  condition: 'all' | 'new' | 'used';
  min?: number | null;
  max?: number | null;
}

const MAX_ITEMS = 1000; // per request

const queryKey = ({type, id}: BrickowlQuery) => `${type}:${id}`;

/** Elements of a part, the main one first. */
export function partQueries(brick: SetBrick): BrickowlQuery[] {
  return BrickUtils.getElementIds(brick).map(id => ({type: 'part', id}));
}

export function legoOffer(price?: UtilsPrice, status?: UtilsStatus): Offer {
  return PriceUtils.hasPrice(price)
    ? {amount: price!.cent_amount! / 100, currency: price!.currency_code, inStock: status === UtilsStatus.StatusAvailable}
    : {inStock: status === UtilsStatus.StatusAvailable};
}

/**
 * Compares the prices of an item in the given currency: the others are kept, but never win.
 * The export compares them in the same way: see comparison.go
 */
export function comparePrices(lego: Offer, queries: BrickowlQuery[], market: Market, currency: string): Comparison {
  const known = queries.map(query => market.prices.get(queryKey(query))).filter(price => price !== undefined);
  const price = known.find(({avg_new, avg_used}) => avg_new !== undefined || avg_used !== undefined) ?? known[0];
  const offer = (amount?: number, lots?: number): Offer =>
    ({amount, currency: market.currency, approximate: market.approximate, inStock: (lots ?? 0) > 0});
  const offers = {lego, new: offer(price?.avg_new, price?.lots_new), used: offer(price?.avg_used, price?.lots_used)};

  let cheapest: PriceSource | undefined;
  for (const source of PRICE_SOURCES) {
    const {amount, currency: offered} = offers[source];
    if (amount !== undefined && offered === currency && (!cheapest || amount < offers[cheapest].amount!)) {
      cheapest = source;
    }
  }
  return {offers, cheapest, url: price?.url};
}

/** Quantity x unit price of all the lines for each source, always in a single currency. */
export function totalBySource(lines: { quantity?: number; comparison: Comparison }[]): SourceTotal[] {
  return PRICE_SOURCES.map(source => {
    const total: SourceTotal = {source, missing: 0};
    for (const {quantity, comparison} of lines) {
      const {amount, currency, approximate} = comparison.offers[source];
      if (amount === undefined || (total.amount !== undefined && currency !== total.currency)) {
        total.missing++;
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

/**
 * Source and condition choose the prices to look at. A line matches when one of them is in the price range and,
 * for `available`, in stock. `missing` keeps the lines without any of these prices.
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
    && (!ranged || (offer.currency === currency && offer.amount! >= (min ?? 0) && offer.amount! <= (max ?? Infinity))));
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
    const items = [...new Map(queries.map(query => [queryKey(query), query])).values()];
    if (items.length === 0) {
      return of(undefined);
    }
    const chunks = Array.from({length: Math.ceil(items.length / MAX_ITEMS)},
      (_, i) => items.slice(i * MAX_ITEMS, (i + 1) * MAX_ITEMS));
    return forkJoin(chunks.map(chunk => this.api.fetchMarketplacePrices({items: chunk}))).pipe(
      map(responses => {
        const available = responses.filter(response => response.available);
        const [first] = available;
        // The rates may change between two answers: their amounts could then not be added
        if (!first || available.some(({currency}) => currency !== first.currency)) {
          return undefined;
        }
        const known = available.flatMap(({prices}) => prices ?? []).filter(({url}) => url);
        return {
          currency: first.currency!,
          approximate: !!first.approximate,
          date: known.map(({date}) => date).sort()[0],
          prices: new Map(known.map(price => [queryKey(price), price])),
        };
      }),
      catchError(() => of(undefined)),
    );
  }

  /** Undefined when the amount is unknown. */
  format({amount, currency, approximate}: Offer): string | undefined {
    return amount === undefined ? undefined
      : (approximate ? '≈\u00a0' : '') + PriceUtils.formatMarketplacePrice(amount, currency!, this.localeService.getXLocale());
  }
}
