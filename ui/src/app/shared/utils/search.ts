import {PriceUtils} from './price';

/** Value a search result is sorted on; undefined when the result has no usable value. */
function sortValue(result: any, sortKey: string): string | number | undefined {
  const item = result.item;
  switch (sortKey) {
    case 'a-z':
      return item?.name || item?.bricklink_name || undefined;
    case 'status':
      return -(item?.status ?? 0);
    case 'price_low_high':
      return item?.price?.cent_amount || undefined;
    case 'price_high_low':
      return item?.price?.cent_amount ? -item.price.cent_amount : undefined;
    case 'id':
      return item?.number || item?.id?.element_id || item?.id?.design_id || undefined;
    default:
      return undefined;
  }
}

const words = (text = ''): string[] => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Exact number first, then names with all the searched words, results with a price, and the biggest sets. */
function relevance({item}: any, query: string): number[] {
  const searched = words(query);
  const numbers = [item?.number, item?.bricklink_number, item?.id?.element_id, item?.id?.design_id];
  const names = [item?.name, item?.bricklink_name].map(words);
  return [
    Number(numbers.includes(query.trim())),
    Number(names.some(name => searched.every(word => name.includes(word)))),
    Number(PriceUtils.hasPrice(item?.price)),
    item?.parts ?? 0,
  ];
}

/** Compares two search results. Results without a value (no name, no price...) always come last. */
export function compareResults(a: any, b: any, sortKey: string, query = ''): number {
  if (sortKey === 'relevance') {
    // Each page after the previous one: what is already read must not move
    const pages = (a.page ?? 1) - (b.page ?? 1);
    if (pages) return pages;
    const scoreB = relevance(b, query);
    return relevance(a, query).map((score, i) => scoreB[i] - score).find(Boolean) ?? 0;
  }
  const valueA = sortValue(a, sortKey);
  const valueB = sortValue(b, sortKey);
  if (valueA === undefined || valueB === undefined) {
    return Number(valueA === undefined) - Number(valueB === undefined);
  }
  if (typeof valueA === 'number' && typeof valueB === 'number') {
    return valueA - valueB;
  }
  return String(valueA).localeCompare(String(valueB), undefined, { numeric: true, sensitivity: 'base' });
}
