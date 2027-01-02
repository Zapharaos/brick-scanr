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

  it('keeps the order of the API by relevance', () => {
    expect(sort('relevance')).toEqual([unnamed, falcon, castle]);
  });

  it('sorts bricks and sets by identifier', () => {
    expect(sort('id')).toEqual([unnamed, castle, falcon]);
  });
});
