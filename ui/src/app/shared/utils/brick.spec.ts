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
