import {Component, Input, OnChanges, OnDestroy, OnInit, SimpleChanges, inject} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {Button} from 'primeng/button';
import {Select} from 'primeng/select';
import {Table} from 'primeng/table';
import {Subscription} from 'rxjs';

/** Sort menu for phones and tablets, where the table shows blocks and its header is hidden. Its content shows before the menu. */
@Component({
  selector: 'app-table-sort',
  imports: [FormsModule, TranslatePipe, Button, Select],
  templateUrl: './table-sort.component.html',
})
export class TableSortComponent implements OnInit, OnChanges, OnDestroy {
  @Input() table!: Table;
  /** `label` is a translation key. */
  @Input() options: { field: string; label: string }[] = [];

  @Input() showLabel = true;

  /** Translated here, not in the template: p-select also reads labels out to screen readers. */
  translatedOptions: { field: string; label: string }[] = [];
  field?: string;
  order: 1 | -1 = 1;

  private readonly translate = inject(TranslateService);
  private labels?: Subscription;

  ngOnChanges({options}: SimpleChanges): void {
    if (!options) return;
    this.labels?.unsubscribe();
    this.labels = this.translate.stream(this.options.map(option => option.label))
      .subscribe(labels => this.translatedOptions = this.options.map(option => ({...option, label: labels[option.label]})));
  }

  ngOnDestroy(): void {
    this.labels?.unsubscribe();
  }

  ngOnInit(): void {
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
