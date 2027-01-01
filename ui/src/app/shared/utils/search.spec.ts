import {compareResults} from './search';

describe('compareResults', () => {
  const unnamed = { item: { id: { design_id: '973pb3364' } } };
  const falcon = { item: { number: '75375', name: 'Millennium Falcon', status: 4, price: { cent_amount: 8499 } } };
  const castle = { item: { number: '10305', bricklink_name: 'castle', status: 1, price: { cent_amount: 39999 } } };
  const sort = (key: string) => [unnamed, falcon, castle].sort((a, b) => compareResults(a, b, key));

  it('puts results without a name last', () => {
    expect(sort('a-z')).toEqual([castle, falcon, unnamed]);
  });

  it('puts results without a price last in both directions', () => {
    expect(sort('price_low_high')).toEqual([falcon, castle, unnamed]);
    expect(sort('price_high_low')).toEqual([castle, falcon, unnamed]);
  });

  it('sorts by status, available first', () => {
    expect(sort('status')).toEqual([falcon, castle, unnamed]);
  });

  it('sorts by relevance: number, then name, price and size', () => {
    const sort = (query: string, ...items: any[]) => items.sort((a, b) => compareResults({item: a}, {item: b}, 'relevance', query)).map(({number}) => number);
    const price = {cent_amount: 999, currency_code: 'EUR'};
    const old = {number: '10039', bricklink_name: "Black Falcon's Fortress", parts: 400};
    const small = {number: '75193', name: 'Microfighter Faucon', bricklink_name: 'Falcon Microfighter', price, parts: 92};
    const big = {number: '75192', name: 'Millennium Falcon', price, parts: 7541};
    const other = {number: '60000', name: 'Café', price, parts: 9000};
    expect(sort('FALCON', old, other, small, big)).toEqual(['75192', '75193', '10039', '60000']);
    expect(sort('10039', big, old)).toEqual(['10039', '75192']);
    expect(sort('cafe', big, other)).toEqual(['60000', '75192']);
    const nextPage = [{item: big, page: 2}, {item: old}].sort((a, b) => compareResults(a, b, 'relevance', 'falcon'));
    expect(nextPage[0].item).withContext('pages stay in order').toBe(old);
  });

  it('sorts bricks and sets by identifier', () => {
    expect(sort('id')).toEqual([unnamed, castle, falcon]);
  });
});
