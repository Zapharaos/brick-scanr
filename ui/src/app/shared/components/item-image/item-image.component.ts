import {Component, Input, OnChanges, SimpleChanges} from '@angular/core';

/**
 * Displays an item image with graceful degradation:
 * 1. Loads `src` (primary image URL)
 * 2. On error, retries once with `fallbackSrc` if provided
 * 3. If everything fails (or `src` is empty), shows a placeholder icon
 *
 * The host fills its (relatively positioned) parent container.
 */
@Component({
  selector: 'app-item-image',
  templateUrl: './item-image.component.html',
  host: {
    class: 'absolute inset-0 flex items-center justify-center'
  }
})
export class ItemImageComponent implements OnChanges {
  @Input() src?: string;
  @Input() fallbackSrc?: string;
  @Input() alt?: string;

  failed = false;
  private triedFallback = false;

  ngOnChanges(changes: SimpleChanges) {
    if (changes['src']) {
      this.failed = false;
      this.triedFallback = false;
    }
  }

  onError(event: Event) {
    const img = event.target as HTMLImageElement;
    if (!this.triedFallback && this.fallbackSrc) {
      this.triedFallback = true;
      img.src = this.fallbackSrc;
    } else {
      this.failed = true;
    }
  }
}
