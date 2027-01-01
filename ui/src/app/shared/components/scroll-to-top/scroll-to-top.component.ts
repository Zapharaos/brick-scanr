import { Component, OnInit, OnDestroy, ChangeDetectorRef, AfterViewInit, PLATFORM_ID, inject } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { Button } from 'primeng/button';
import {TranslatePipe} from '@ngx-translate/core';

@Component({
  selector: 'app-scroll-to-top',
  standalone: true,
  imports: [CommonModule, Button, TranslatePipe],
  templateUrl: './scroll-to-top.component.html',
  styleUrl: './scroll-to-top.component.scss'
})
export class ScrollToTopComponent implements OnInit, AfterViewInit, OnDestroy {
  isVisible = false;
  private scrollContainer: HTMLElement | null = null;
  private lastScrollTop = 0;
  private boundOnScroll: () => void;
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  constructor(private cdr: ChangeDetectorRef) {
    this.boundOnScroll = this.onScroll.bind(this);
  }

  ngOnInit() {
    // Initialization logic moved to ngAfterViewInit
  }

  ngAfterViewInit() {
    // Browser-only: no DOM (and no timers to flush) during SSR / prerender.
    if (!this.isBrowser) {
      return;
    }
    // Use setTimeout to ensure DOM is fully rendered
    setTimeout(() => {
      // Find the scrollable container (the div with overflow-y-auto)
      this.scrollContainer = document.querySelector('.overflow-y-auto') as HTMLElement;

      if (this.scrollContainer) {
        this.scrollContainer.addEventListener('scroll', this.boundOnScroll);
      }
    }, 0);
  }

  ngOnDestroy() {
    if (this.scrollContainer) {
      this.scrollContainer.removeEventListener('scroll', this.boundOnScroll);
    }
  }

  private onScroll() {
    if (this.scrollContainer) {
      // Only on the way up, and not over the footer: it would hide what is being read
      const {scrollTop, scrollHeight, clientHeight} = this.scrollContainer;
      const newVisibility = scrollTop > 300 && scrollTop < this.lastScrollTop && scrollHeight - clientHeight - scrollTop > 150;
      this.lastScrollTop = scrollTop;
      if (this.isVisible !== newVisibility) {
        this.isVisible = newVisibility;
        this.cdr.detectChanges();
      }
    }
  }

  scrollToTop() {
    if (this.scrollContainer) {
      this.scrollContainer.scrollTo({
        top: 0,
        behavior: 'smooth'
      });
    }
  }
}



