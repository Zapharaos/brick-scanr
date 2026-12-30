import {Component, DestroyRef, Input, OnInit, inject} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormsModule} from '@angular/forms';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {Button} from 'primeng/button';
import {Select} from 'primeng/select';
import {Table} from 'primeng/table';

/** Sort menu for phones, where the table shows blocks and its header is hidden. Its content shows before the menu. */
@Component({
  selector: 'app-table-sort',
  imports: [FormsModule, TranslatePipe, Button, Select],
  templateUrl: './table-sort.component.html',
})
export class TableSortComponent implements OnInit {
  @Input() table!: Table;
  /** `label` is a translation key. */
  @Input() options: { field: string; label: string }[] = [];

  @Input() showLabel = true;

  /** Translated here, not in the template: p-select also reads labels out to screen readers. */
  translatedOptions: { field: string; label: string }[] = [];
  field?: string;
  order: 1 | -1 = 1;

  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.translate.stream(this.options.map(option => option.label))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(labels => this.translatedOptions = this.options.map(option => ({...option, label: labels[option.label]})));
    this.field = this.table.multiSortMeta?.[0]?.field;
  }

  reverse(): void {
    this.order = this.order === 1 ? -1 : 1;
    this.apply();
  }

  apply(): void {
    if (!this.field) return;
    this.table.multiSortMeta = [{field: this.field, order: this.order}];
    this.table.sortMultiple();
  }
}
