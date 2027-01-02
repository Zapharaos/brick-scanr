import {TestBed} from '@angular/core/testing';
import {NavigationEnd, NavigationStart, Router} from '@angular/router';
import {Subject} from 'rxjs';
import {ScrollService} from './scroll.service';

describe('ScrollService', () => {
  const events = new Subject<any>();
  let layout: HTMLElement;
  let page: HTMLElement;

  beforeEach(() => {
    jasmine.clock().install();
    layout = document.createElement('app-basic-layout');
    layout.innerHTML = '<div style="height: 100px; overflow-y: auto"><div></div></div>';
    document.body.append(layout);
    page = layout.firstElementChild as HTMLElement;
    TestBed.configureTestingModule({providers: [{provide: Router, useValue: {events}}]});
    TestBed.inject(ScrollService).init();
  });

  afterEach(() => {
    jasmine.clock().uninstall();
    layout.remove();
  });

  const setHeight = (height: number) => (page.firstElementChild as HTMLElement).style.height = `${height}px`;
  const navigate = (id: number, restored?: number) => {
    events.next(new NavigationStart(id, '/', restored ? 'popstate' : 'imperative', restored ? {navigationId: restored} as any : null));
    page.scrollTop = 0; // a new page
    events.next(new NavigationEnd(id, '/', '/'));
  };

  it('waits for the content to come back, and starts new pages at the top', () => {
    navigate(1);
    setHeight(2000);
    page.scrollTop = 700;
    navigate(2);
    jasmine.clock().tick(100);
    expect(page.scrollTop).toBe(0);

    setHeight(50);
    navigate(3, 1);
    jasmine.clock().tick(100);
    setHeight(2000);
    jasmine.clock().tick(100);
    expect(page.scrollTop).toBe(700);
  });

  it('lets the user scroll', () => {
    navigate(1);
    setHeight(2000);
    page.scrollTop = 700;
    navigate(2);
    navigate(3, 1);
    window.dispatchEvent(new Event('wheel'));
    jasmine.clock().tick(100);
    expect(page.scrollTop).toBe(0);
  });
});
