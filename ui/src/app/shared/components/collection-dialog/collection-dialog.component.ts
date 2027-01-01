import {Component, inject, output, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {TranslatePipe} from '@ngx-translate/core';
import {Button} from 'primeng/button';
import {Dialog} from 'primeng/dialog';
import {InputNumber} from 'primeng/inputnumber';
import {InputText} from 'primeng/inputtext';
import {SelectButton} from 'primeng/selectbutton';
import {PrimeTemplate} from 'primeng/api';
import {LocaleService} from '@core/services/locale.service';
import {CollectionItem, CollectionService} from '@shared/services/collection.service';
import {NotificationUtilsService} from '@shared/services/notification-utils.service';

/** Purchase details of an item: saves it in the inventory. Or only the quantity of a wish, which stays in the wishlist. */
@Component({
  selector: 'app-collection-dialog',
  imports: [Button, Dialog, FormsModule, InputNumber, InputText, PrimeTemplate, SelectButton, TranslatePipe],
  templateUrl: './collection-dialog.component.html',
})
export class CollectionDialogComponent {
  private readonly collection = inject(CollectionService);
  private readonly toast = inject(NotificationUtilsService);
  protected readonly localeService = inject(LocaleService);

  /** The user asks to remove the item. */
  readonly removed = output<CollectionItem>();

  protected readonly conditions = ['new', 'used'];
  protected readonly item = signal<CollectionItem | undefined>(undefined);
  protected visible = false;
  protected quantityOnly = false;
  protected saving = false;
  protected quantity = 1;
  protected price: number | null = null;
  protected currency = '';
  protected date = '';
  protected condition: CollectionItem['condition'] | null = null;

  open(item: CollectionItem, quantityOnly = false): void {
    this.quantityOnly = quantityOnly;
    this.item.set(item);
    this.quantity = item.quantity;
    this.price = item.price ? item.price.cent_amount! / 100 : null;
    this.currency = item.price?.currency_code ?? this.localeService.getCurrency();
    this.date = item.date ?? '';
    this.condition = item.condition ?? null;
    this.visible = true;
  }

  /** The marketplaces price a part by its color. */
  protected isColorless(): boolean {
    return this.item()?.kind === 'brick' && !this.item()!.element_id;
  }

  protected title(): string {
    const item = this.item();
    if (this.quantityOnly) return 'collection.edit-quantity';
    if (item?.id === undefined) return 'collection.add-inventory';
    return item.list === 'wishlist' ? 'collection.move' : 'collection.edit';
  }

  protected remove(): void {
    this.visible = false;
    this.removed.emit(this.item()!);
  }

  protected async save(): Promise<void> {
    this.saving = true;
    try {
      await this.collection.save(this.quantityOnly ? {...this.item()!, quantity: this.quantity} : {
        ...this.item()!,
        list: 'inventory',
        quantity: this.quantity,
        price: this.price === null ? undefined : {cent_amount: Math.round(this.price * 100), currency_code: this.currency},
        date: this.date || undefined,
        condition: this.condition ?? undefined,
      });
      this.visible = false;
      if (!this.quantityOnly) {
        this.toast.showToastSuccessWithTranslate('collection.saved');
      }
    } catch {
      this.toast.showToastErrorWithTranslate('collection.error');
    } finally {
      this.saving = false;
    }
  }
}
