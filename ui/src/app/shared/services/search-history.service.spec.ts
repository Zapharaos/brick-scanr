import {SearchHistoryService} from './search-history.service';

describe('SearchHistoryService', () => {
  const labels = (history: SearchHistoryService) => history.entries().map(e => e.type ? `${e.query} (${e.type})` : e.query);

  beforeEach(() => localStorage.removeItem('search.history'));
  afterEach(() => localStorage.removeItem('search.history'));

  it('keeps the latest searches first, without duplicates', () => {
    const history = new SearchHistoryService();
    history.add('falcon', 'set');
    history.add('3001');
    history.add(' Falcon ', 'set');
    history.add('falcon');
    history.add('  ');

    expect(labels(history)).toEqual(['falcon', 'Falcon (set)', '3001']);
    expect(labels(new SearchHistoryService())).withContext('after a reload').toEqual(['falcon', 'Falcon (set)', '3001']);
  });

  it('keeps 10 searches', () => {
    const history = new SearchHistoryService();
    for (let i = 1; i <= 15; i++) {
      history.add(`${i}`);
    }
    expect(history.entries().length).toBe(10);
    expect(history.entries()[0].query).toBe('15');
    expect(history.entries()[9].query).toBe('6');
  });

  it('removes one search, or all', () => {
    const history = new SearchHistoryService();
    history.add('falcon');
    history.add('falcon', 'set');
    history.remove({query: 'falcon', type: 'set'});
    expect(labels(history)).toEqual(['falcon']);
    history.clear();
    expect(new SearchHistoryService().entries()).toEqual([]);
  });

  it('keeps the searches made in another tab', () => {
    const history = new SearchHistoryService();
    new SearchHistoryService().add('from another tab');
    history.add('falcon');
    expect(labels(history)).toEqual(['falcon', 'from another tab']);
  });

  it('ignores a corrupted storage', () => {
    localStorage.setItem('search.history', '{oops');
    expect(new SearchHistoryService().entries()).toEqual([]);
    localStorage.setItem('search.history', '[null, 1, {"query": 2}, {"query": "a", "type": "x"}, {"query": "ok"}]');
    expect(new SearchHistoryService().entries()).toEqual([{query: 'ok'}]);
  });

  it('works without storage', () => {
    spyOn(Storage.prototype, 'getItem').and.throwError('denied');
    spyOn(Storage.prototype, 'setItem').and.throwError('denied');
    const history = new SearchHistoryService();
    history.add('falcon');
    expect(history.entries().length).toBe(1);
  });
});
