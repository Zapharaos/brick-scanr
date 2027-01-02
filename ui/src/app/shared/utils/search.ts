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

/** Compares two search results. Results without a value (no name, no price...) always come last. */
export function compareResults(a: any, b: any, sortKey: string): number {
  if (sortKey === 'relevance') return 0; // the order of the API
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
