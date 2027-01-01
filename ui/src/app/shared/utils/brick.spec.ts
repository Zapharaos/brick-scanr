import {UtilsStatus} from '@core/api';
import {BrickFilter, BrickUtils} from './brick';

it('filterList combines the text and the availability or the missing references', () => {
  const price = {cent_amount: 10, currency_code: 'EUR'};
  const bricks = [
    {name: 'PLATE 1X2', status: UtilsStatus.StatusAvailable, price},
    {name: 'PLATE 1X4', status: UtilsStatus.StatusOutOfStock, price},
    {name: 'TILE 1X2', status: UtilsStatus.StatusAvailable, price},
    {name: 'PLATE 2X2'},
  ];
  const names = (text: string, filter: BrickFilter) => BrickUtils.filterList(bricks, text, filter, key => key).map(b => b.name);
  expect(names('', 'all').length).toBe(4);
  expect(names('', 'available')).toEqual(['PLATE 1X2', 'TILE 1X2']);
  expect(names('plate', 'available')).toEqual(['PLATE 1X2']);
  expect(names('', 'missing')).toEqual(['PLATE 2X2']);
  expect(names('tile', 'missing')).toEqual([]);
});

it('finds a color in the language of the page too', () => {
  const bricks = [{name: 'PLATE', color: {name: 'Black', family_key: '26'}}, {name: 'TILE', color: {name: 'White', family_key: '999'}}, {name: 'BEAM'}];
  const found = (text: string) => BrickUtils.filterList(bricks, text, 'all', key => key === 'brick.families.26' ? 'Noir' : key).map(b => b.name);
  expect([found('noir'), found('black'), found('families')]).toEqual([['PLATE'], ['PLATE'], []]);
});
