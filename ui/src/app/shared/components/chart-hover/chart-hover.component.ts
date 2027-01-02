import {Component, computed, ElementRef, inject, input, signal} from '@angular/core';

/** In percents of the chart, from its top left corner. */
export interface ChartPoint {
  x: number;
  y: (number | undefined)[];
}

/** Details of the point of a chart which is the closest to the pointer. It must have the size of the chart it contains. */
@Component({
  selector: 'app-chart-hover',
  template: `
    <ng-content/>
    @if (hovered(); as point) {
      <div class="absolute inset-y-0 w-px bg-[color:var(--text-secondary-color)] pointer-events-none" [style.left.%]="point.x"></div>
      @for (y of point.y; track $index) {
        @if (y !== undefined) {
          <div class="absolute w-2 h-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[color:var(--p-text-color)] pointer-events-none" [style.left.%]="point.x" [style.top.%]="y"></div>
        }
      }
      <!-- Shifted as much as it is far along the chart, so that it never goes past its sides -->
      <div class="absolute bottom-full z-10 mb-2 px-3 py-2 rounded-border border border-surface-200 dark:border-surface-700 bg-surface-0 dark:bg-surface-900 shadow-md whitespace-nowrap pointer-events-none"
           [style.left.%]="point.x" [style.transform]="'translateX(-' + point.x + '%)'">
        <p class="text-light">{{ point.title }}</p>
        <dl class="grid grid-cols-[auto_auto] gap-x-4 text-left">
          @for (row of point.rows; track row[0]) {
            <dt>{{ row[0] }}</dt>
            <dd class="font-bold text-right tabular-nums">{{ row[1] }}</dd>
          }
        </dl>
      </div>
    }
  `,
  host: {
    class: 'block relative touch-pan-y',
    '(pointermove)': 'move($event)',
    '(pointerdown)': 'move($event)',
    // A finger always leaves: the details then stay until the next tap
    '(pointerleave)': '$event.pointerType === "mouse" && index.set(undefined)',
    '(document:pointerdown)': 'element.contains($any($event.target)) || index.set(undefined)',
  },
})
export class ChartHoverComponent {
  readonly points = input.required<ChartPoint[]>();
  /** Title, then labels and values of the point at this index. */
  readonly describe = input.required<(index: number) => { title: string; rows: [string, string][] }>();

  protected readonly element: HTMLElement = inject(ElementRef).nativeElement;
  protected readonly index = signal<number | undefined>(undefined);
  protected readonly hovered = computed(() => {
    const index = this.index();
    const point = index === undefined ? undefined : this.points()[index];
    return point && {...point, ...this.describe()(index!)};
  });

  protected move({clientX}: PointerEvent): void {
    const {left, width} = this.element.getBoundingClientRect();
    const x = (clientX - left) / width * 100;
    const distances = this.points().map(point => Math.abs(point.x - x));
    this.index.set(distances.indexOf(Math.min(...distances)));
  }
}
