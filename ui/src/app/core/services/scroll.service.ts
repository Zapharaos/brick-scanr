import {inject, Injectable} from '@angular/core';
import {NavigationEnd, NavigationStart, Router} from '@angular/router';

/** Goes back to the same place with the back and forward buttons: the browser cannot, as pages scroll inside the layout. */
@Injectable({providedIn: 'root'})
export class ScrollService {
  private readonly router = inject(Router);
  /** Scroll position of each page of this visit, by navigation. */
  private readonly positions = new Map<number, number>();
  private current = 0;
  private target = 0;
  private restoring?: AbortController;

  init(): void {
    this.router.events.subscribe(event => {
      if (event instanceof NavigationStart) {
        // Left before its content was back: the place to keep is the one it was going to
        this.positions.set(this.current, this.restoring ? this.target : this.container()?.scrollTop ?? 0);
        this.stop();
        this.target = this.positions.get(event.restoredState?.navigationId ?? -1) ?? 0;
      } else if (event instanceof NavigationEnd) {
        this.current = event.id;
        if (this.target > 0) this.restore();
      }
    });
  }

  private container(): HTMLElement | null {
    return document.querySelector('app-basic-layout > div');
  }

  /** Waits for the content to be long enough, unless the user scrolls first. */
  private restore(): void {
    const restoring = this.restoring = new AbortController();
    for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
      window.addEventListener(type, () => this.stop(), {signal: restoring.signal, passive: true});
    }
    const timer = setInterval(() => {
      const container = this.container();
      if (!container) return;
      container.scrollTop = this.target;
      if (Math.abs(container.scrollTop - this.target) < 2) this.stop();
    }, 50);
    const timeout = setTimeout(() => this.stop(), 5000);
    restoring.signal.addEventListener('abort', () => {
      clearInterval(timer);
      clearTimeout(timeout);
    });
  }

  private stop(): void {
    this.restoring?.abort();
    this.restoring = undefined;
  }
}
