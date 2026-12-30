import {fakeAsync, tick} from '@angular/core/testing';
import {SetruntimePacketType} from '@core/api';
import {SetService} from './set.service';

class FakeWebSocket {
  static opened: FakeWebSocket[] = [];
  onerror?: (event: unknown) => void;
  onmessage?: (event: {data: string}) => void;
  constructor() {
    FakeWebSocket.opened.push(this);
  }
  close() {}
}

describe('SetService reconnection', () => {
  const realWebSocket = window.WebSocket;
  let service: SetService;
  let toast: jasmine.Spy;
  let navigate: jasmine.Spy;

  const last = () => FakeWebSocket.opened[FakeWebSocket.opened.length - 1];

  beforeEach(() => {
    FakeWebSocket.opened = [];
    window.WebSocket = FakeWebSocket as any;
    toast = jasmine.createSpy('toast');
    navigate = jasmine.createSpy('navigate');
    service = new SetService(
      {showToastErrorWithTranslate: toast} as any,
      {} as any,
      {navigate} as any,
      {getUrlPath: () => 'en-us'} as any,
      {track: () => undefined} as any,
    );
  });

  afterEach(() => {
    window.WebSocket = realWebSocket;
  });

  it('gives up after a few spaced attempts when the server is down', fakeAsync(() => {
    service.init('id');
    for (let i = 0; i < 10; i++) {
      last().onerror?.(new Event('error'));
      tick(60_000);
    }

    expect(FakeWebSocket.opened.length).toBe(4);
    expect(toast).toHaveBeenCalledTimes(2);
    expect(navigate).toHaveBeenCalledTimes(1);
  }));

  it('keeps feeding the page after a successful reconnection', fakeAsync(() => {
    service.init('id');
    let name: string | undefined;
    service.getSet$('id').subscribe(set => name = set?.name);

    last().onerror?.(new Event('error'));
    expect(FakeWebSocket.opened.length).toBe(1);
    tick(1000);
    last().onmessage?.({data: JSON.stringify({type: SetruntimePacketType.PacketTypeInit, set: {name: 'Falcon'}})});

    expect(name).toBe('Falcon');
  }));

  it('does not reconnect once the page is left', fakeAsync(() => {
    service.init('id');
    last().onerror?.(new Event('error'));
    service.disconnect('id');
    tick(60_000);

    expect(FakeWebSocket.opened.length).toBe(1);
  }));
});
