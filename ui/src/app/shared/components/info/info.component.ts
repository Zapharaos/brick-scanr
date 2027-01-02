import {Component, ElementRef, input, signal, viewChild} from '@angular/core';
import {ButtonDirective} from 'primeng/button';
import {Popover} from 'primeng/popover';

/** Button that opens its content, for details that would clutter the page. */
@Component({
  selector: 'app-info',
  imports: [ButtonDirective, Popover],
  template: `
    <button #button pButton type="button" severity="secondary" [text]="true" [rounded]="true" class="!w-8 !h-8 !p-0 justify-center"
            [title]="label()" [attr.aria-label]="label()" [attr.aria-expanded]="open()" (click)="popover.toggle($event)">
      <i class="pi pi-info-circle" aria-hidden="true"></i>
    </button>
    <!-- At the end of the page: the keyboard would not find it without the focus -->
    <p-popover #popover [ariaLabel]="label()" (onShow)="open.set(true); details.focus()" (onHide)="onHide(details)">
      <div #details tabindex="-1" class="flex flex-col gap-3 w-[24rem] max-w-[calc(100vw-4rem)] max-h-[60vh] overflow-auto outline-none"><ng-content/></div>
    </p-popover>
  `,
})
export class InfoComponent {
  readonly label = input.required<string>();
  protected readonly open = signal(false);
  private readonly button = viewChild.required<ElementRef<HTMLElement>>('button');

  protected onHide(details: HTMLElement): void {
    this.open.set(false);
    // Not when a click elsewhere took the focus
    const focused = document.activeElement;
    if (focused === document.body || details.contains(focused)) this.button().nativeElement.focus({preventScroll: true});
  }
}
