import {Component, computed, effect, inject, input, OnInit} from '@angular/core';
import {TranslatePipe} from '@ngx-translate/core';
import {Button} from 'primeng/button';
import {BrickLocale, SetExternal} from '@core/api';
import {CollectionDialogComponent} from '@shared/components/collection-dialog/collection-dialog.component';
import {CollectionService, isSameItem, itemFromBrick, itemFromSet} from '@shared/services/collection.service';
import {NotificationUtilsService} from '@shared/services/notification-utils.service';

/** Adds the set or brick of a page to the inventory or the wishlist. */
@Component({
  selector: 'app-collection-actions',
  imports: [Button, CollectionDialogComponent, TranslatePipe],
  templateUrl: './collection-actions.component.html',
})
export class CollectionActionsComponent implements OnInit {
  readonly set = input<SetExternal>();
  readonly brick = input<BrickLocale>();

  private readonly collection = inject(CollectionService);
  private readonly toast = inject(NotificationUtilsService);

  protected readonly item = computed(() => {
    const set = this.set();
    const brick = this.brick();
    return set ? itemFromSet(set) : brick && itemFromBrick(brick);
  }, {equal: (a, b) => JSON.stringify(a) === JSON.stringify(b)}); // the set changes with each batch of parts
  private readonly saved = computed(() => this.collection.items().filter(other => isSameItem(other, this.item()!)));
  protected readonly owned = computed(() => this.saved()
    .reduce((total, {list, quantity}) => list === 'inventory' ? total + quantity : total, 0));
  protected readonly wished = computed(() => this.saved().find(({list}) => list === 'wishlist'));

  constructor() {
    effect(() => {
      const item = this.item();
      if (item) this.collection.refreshLegoPrice(item).catch(() => undefined); // the older price stays, with its date
    });
  }

  ngOnInit(): void {
    this.collection.load().catch(() => undefined); // told when the user adds the item
  }

  protected async toggleWishlist(): Promise<void> {
    const wished = this.wished();
    try {
      await (wished ? this.collection.remove(wished) : this.collection.save({...this.item()!, list: 'wishlist'}));
    } catch {
      this.toast.showToastErrorWithTranslate('collection.error');
    }
  }
}
