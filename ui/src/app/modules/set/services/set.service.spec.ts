import {SetService} from './set.service';

class FakeWebSocket {
  static opened: FakeWebSocket[] = [];
  onerror?: (event: unknown) => void;
  constructor() {
    FakeWebSocket.opened.push(this);
  }
  close() {}
}

describe('SetService', () => {
  const realWebSocket = window.WebSocket;

  beforeEach(() => {
    FakeWebSocket.opened = [];
    window.WebSocket = FakeWebSocket as any;
  });

  afterEach(() => {
    window.WebSocket = realWebSocket;
  });

  it('reports a lost connection once, without reconnecting by itself', () => {
    const service = new SetService({} as any, {track: () => undefined} as any);
    const failures: unknown[] = [];
    service.failures$.subscribe(failure => failures.push(failure));

    service.init('id');
    FakeWebSocket.opened[0].onerror?.(new Event('error'));

    expect(failures).toEqual([{wsId: 'id', errorKey: 'shared.websocket.error.failed'}]);
    expect(FakeWebSocket.opened.length).toBe(1);
  });
});
