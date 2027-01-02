import {UtilsStatus} from '@core/api';
import {CollectionItem, CollectionService, findSetSlug, isSameItem, itemFromSet, parseBackup, totalPaid} from './collection.service';

describe('CollectionService', () => {
  const falcon: CollectionItem = {
    list: 'inventory', kind: 'set', number: '75192', name: 'Millennium Falcon', quantity: 2,
    price: {cent_amount: 64999, currency_code: 'EUR'}, date: '2026-12-24', condition: 'new',
    lego_price: {cent_amount: 84999, currency_code: 'EUR'}, lego_date: '2026-12-24',
  };
  const brick: CollectionItem = {
    list: 'wishlist', kind: 'brick', element_id: '300126', design_id: '3001', color: 'Black', name: 'Brick 2x4', quantity: 40,
  };
  let service: CollectionService;
  const content = () => service.items().map(({id, ...item}) => item);

  beforeEach(async () => {
    service = new CollectionService();
    await service.replaceAll([]);
  });

  afterAll(() => service.replaceAll([]));

  it('keeps the items, newest first, with their changes', async () => {
    await service.save(falcon);
    await service.save(brick);
    await service.save({...service.items()[1], quantity: 3});

    service = new CollectionService();
    await service.load();
    expect(content()).toEqual([brick, {...falcon, quantity: 3}]);

    await service.remove(service.items()[0]);
    await service.load();
    expect(content()).toEqual([{...falcon, quantity: 3}]);
  });

  it('gives the same collection after an export and an import', async () => {
    await service.save(falcon);
    await service.save(brick);
    const file = await service.backup();
    await service.replaceAll([]);

    await service.replaceAll(parseBackup(file));
    expect(JSON.parse(await service.backup())).toEqual(JSON.parse(file));
    expect(service.items().length).toBe(2);
  });

  it('refuses an invalid file', () => {
    const file = (item: object) => JSON.stringify({app: 'brickscanr', version: 1, items: [falcon, item]});
    expect(parseBackup(file(brick)).length).toBe(2);
    for (const wrong of [
      {quantity: 0}, {quantity: 1.5}, {quantity: '2'}, {list: 'other'}, {kind: 'set'}, {name: 1}, {date: '2026-13-45'},
      {condition: 'broken'}, {price: {cent_amount: 10}}, {price: {cent_amount: -1, currency_code: 'EUR'}}, {color: {}}, {lego_price: {cent_amount: 10}}, {lego_date: 'x'},
    ]) {
      expect(() => parseBackup(file({...brick, ...wrong}))).withContext(JSON.stringify(wrong)).toThrow();
    }
    expect(() => parseBackup('not json')).toThrow();
    expect(() => parseBackup('null')).toThrow();
    expect(() => parseBackup('{"items": []}')).toThrow();
  });

  it('changes nothing when replacing fails', async () => {
    await service.save(falcon);
    await expectAsync(service.replaceAll([brick, {...brick, name: (() => 1) as any}])).toBeRejected();
    await service.load();
    expect(content()).toEqual([falcon]);
  });

  it('dates the LEGO.com price from the server, and refreshes nothing else', async () => {
    const seen = (day: string, cent_amount: number, number = '75192') =>
      itemFromSet({number, price: {cent_amount, currency_code: 'EUR', fetchedAt: Date.parse(day + 'T10:00Z')}})!;
    expect(seen('2026-12-25', 100).lego_date).toBe('2026-12-25');
    expect(itemFromSet({number: '1', price: {cent_amount: 100, currency_code: 'EUR'}})!.lego_price).toBeUndefined(); // unknown date
    expect(itemFromSet({number: '1', status: UtilsStatus.StatusRetired, price: {cent_amount: 100, currency_code: 'EUR', fetchedAt: 1}})!.lego_retired).toBeTrue();

    const wished: CollectionItem = {list: 'wishlist', kind: 'set', number: '75192', name: 'Falcon', quantity: 1};
    await service.save(falcon);
    await service.save(wished);
    await service.save(brick);
    await service.refreshLegoPrice(seen('2026-12-23', 1)); // older than the saved one
    expect(content()[2]).toEqual(falcon);
    await service.refreshLegoPrice(seen('2026-12-26', 79999));
    await service.refreshLegoPrice(seen('2026-12-26', 5, '10294')); // not in the collection
    const price = {lego_price: {cent_amount: 79999, currency_code: 'EUR'}, lego_date: '2026-12-26', lego_retired: undefined};
    expect(content()).toEqual([brick, {...wished, ...price}, {...falcon, ...price}]);
  });

  it('adds up what was paid, per currency', () => {
    expect(totalPaid([falcon, brick, {...falcon, quantity: 1, price: {cent_amount: 500, currency_code: 'USD'}}])).toEqual([
      {currency_code: 'EUR', cent_amount: 129998}, {currency_code: 'USD', cent_amount: 500},
    ]);
  });

  it('recognizes the same item', () => {
    expect(isSameItem(falcon, {...falcon, name: 'Other language', quantity: 1})).toBeTrue();
    expect(isSameItem(falcon, brick)).toBeFalse();
    expect(isSameItem(brick, {...brick, element_id: '300101'})).toBeFalse();
    expect(isSameItem(brick, {...brick, element_id: undefined})).toBeFalse();
  });

  it('finds the page of a set only when a single one has this number', () => {
    const lego = {item: {number: '75192', bricklink_number: '75192-1', slug: 'falcon-75192', bricklink_slug: 'other'}};
    const old = {item: {bricklink_number: '375-1', bricklink_slug: 'castle-375'}};
    expect(findSetSlug([old, lego], '75192')).toBe('falcon-75192');
    expect(findSetSlug([old, lego], '375-1')).toBe('castle-375');
    expect(findSetSlug([lego, lego], '75192')).toBeUndefined();
    expect(findSetSlug([lego], '7519')).toBeUndefined();
    expect(findSetSlug(undefined, '75192')).toBeUndefined();
  });
});
