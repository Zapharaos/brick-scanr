import {UtilsStatus} from '@core/api';
import {BrickUtils} from './brick';

it('filterList combines the text and the availability', () => {
  const bricks = [
    {name: 'PLATE 1X2', status: UtilsStatus.StatusAvailable},
    {name: 'PLATE 1X4', status: UtilsStatus.StatusOutOfStock},
    {name: 'TILE 1X2', status: UtilsStatus.StatusAvailable},
    {name: 'PLATE 2X2'},
  ];
  const names = (text: string, availableOnly: boolean) => BrickUtils.filterList(bricks, text, availableOnly, key => key).map(b => b.name);
  expect(names('', false).length).toBe(4);
  expect(names('', true)).toEqual(['PLATE 1X2', 'TILE 1X2']);
  expect(names('plate', true)).toEqual(['PLATE 1X2']);
});
