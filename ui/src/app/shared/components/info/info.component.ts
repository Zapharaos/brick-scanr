import {Component, input} from '@angular/core';
import {Button} from 'primeng/button';
import {Popover} from 'primeng/popover';

/** Button that opens its content, for details that would clutter the page. */
@Component({
  selector: 'app-info',
  imports: [Button, Popover],
  template: `
    <p-button severity="secondary" [text]="true" [rounded]="true" icon="pi pi-info-circle" styleClass="!w-8 !h-8"
              [title]="label()" [ariaLabel]="label()" (onClick)="popover.toggle($event)"/>
    <p-popover #popover [ariaLabel]="label()">
      <div class="flex flex-col gap-3 w-[24rem] max-w-[calc(100vw-4rem)] max-h-[60vh] overflow-auto"><ng-content/></div>
    </p-popover>
  `,
})
export class InfoComponent {
  readonly label = input.required<string>();
}
