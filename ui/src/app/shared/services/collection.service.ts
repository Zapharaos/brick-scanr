import {Injectable, signal} from '@angular/core';
import {BrickLocale, HandlersSearchResponseItem, SetExternal, UtilsPrice, UtilsStatus} from '@core/api';
import {PriceUtils} from '@shared/utils/price';

export type CollectionList = 'inventory' | 'wishlist';

/** Name and image are copied so that the list displays without one request per item. */
export interface CollectionItem {
  /** Given by the database, grows with each addition. */
  id?: number;
  list: CollectionList;
  kind: 'set' | 'brick';
  /** Set number. Our own set IDs and slugs disappear with the server's cache. */
  number?: string;
  element_id?: string;
  design_id?: string;
  color?: string;
  name: string;
  image_url?: string;
  fallback_image_url?: string;
  quantity: number;
  /** Paid for one unit. */
  price?: UtilsPrice;
  /** YYYY-MM-DD */
  date?: string;
  condition?: 'new' | 'used';
  /** LEGO.com price of one unit, updated when the page of the item is open: asking for it here takes one request per item. */
  lego_price?: UtilsPrice;
  /** YYYY-MM-DD, day the server got the price. */
  lego_date?: string;
  /** LEGO no longer sells it: its price is only a memory. */
  lego_retired?: boolean;
}

const legoPrice = (price?: UtilsPrice, status?: UtilsStatus): Pick<CollectionItem, 'lego_price' | 'lego_date' | 'lego_retired'> => PriceUtils.hasPrice(price) && price!.fetchedAt ? {
  lego_price: {cent_amount: price!.cent_amount, currency_code: price!.currency_code},
  lego_date: new Date(price!.fetchedAt).toISOString().slice(0, 10),
  ...(status === UtilsStatus.StatusRetired ? {lego_retired: true} : {}),
} : {};

export function itemFromSet(set: SetExternal): CollectionItem | undefined {
  const number = set.number || set.bricklink_number;
  return number ? {
    list: 'inventory', kind: 'set', quantity: 1, number,
    name: set.name || set.bricklink_name || number,
    image_url: set.image_url || undefined, fallback_image_url: set.fallback_image_url || undefined,
    ...legoPrice(set.price, set.status),
  } : undefined;
}

/** Address of the only set with this number; undefined when none or several match. */
export function findSetSlug(results: HandlersSearchResponseItem[] | undefined, number: string): string | undefined {
  const sets = (results ?? []).map(({item}) => item as SetExternal | undefined)
    .filter(set => set?.number === number || set?.bricklink_number === number);
  return sets.length === 1 ? sets[0]!.slug || sets[0]!.bricklink_slug || undefined : undefined;
}

export function itemFromBrick(brick: BrickLocale): CollectionItem | undefined {
  const element_id = brick.id?.element_id?.trim() || undefined;
  const design_id = brick.id?.design_id?.trim() || undefined;
  return element_id || design_id ? {
    list: 'inventory', kind: 'brick', quantity: 1, element_id, design_id,
    color: brick.color?.name || undefined,
    name: brick.name || (element_id ?? design_id)!,
    image_url: brick.image_url || undefined, fallback_image_url: brick.fallback_image_url || undefined,
    ...legoPrice(brick.price),
  } : undefined;
}

export function isSameItem(a: CollectionItem, b: CollectionItem): boolean {
  return a.kind === b.kind && a.number === b.number && a.element_id === b.element_id
    && (!!a.element_id || (a.design_id === b.design_id && a.color === b.color));
}

/** Total paid, one amount per currency. */
export function totalPaid(items: CollectionItem[]): UtilsPrice[] {
  const totals = new Map<string, number>();
  for (const {price, quantity} of items) {
    if (price) {
      totals.set(price.currency_code!, (totals.get(price.currency_code!) ?? 0) + price.cent_amount! * quantity);
    }
  }
  return [...totals].map(([currency_code, cent_amount]) => ({currency_code, cent_amount}));
}

/** Reads a backup file. Throws when anything in it is invalid. */
export function parseBackup(text: string): CollectionItem[] {
  const backup = JSON.parse(text);
  if (backup?.app !== 'brickscanr' || backup.version !== 1 || !Array.isArray(backup.items)) {
    throw new Error('not a BrickScanr backup');
  }
  return backup.items.map(parseItem);
}

function parseItem(raw: any): CollectionItem {
  const check = (valid: boolean) => {
    if (!valid) throw new Error('invalid item in the backup');
  };
  const text = (value: unknown) => {
    check(value === undefined || typeof value === 'string');
    return value as string | undefined;
  };
  const image = (value: unknown) => /^https?:\/\//.test(text(value) ?? '') ? value as string : undefined;

  check(raw !== null && typeof raw === 'object');
  check(raw.list === 'inventory' || raw.list === 'wishlist');
  check(raw.kind === 'set' ? !!raw.number : raw.kind === 'brick' && !!(raw.element_id || raw.design_id));
  check(typeof raw.name === 'string');
  check(Number.isSafeInteger(raw.quantity) && raw.quantity > 0);
  const price = (value: any): UtilsPrice | undefined => {
    check(value === undefined || (Number.isSafeInteger(value?.cent_amount) && value.cent_amount >= 0
      && /^[A-Z]{3}$/.test(value.currency_code)));
    return value && {cent_amount: value.cent_amount, currency_code: value.currency_code};
  };
  const date = (value: any): string | undefined => {
    check(value === undefined || (/^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(value))));
    return value;
  };
  check(raw.condition === undefined || raw.condition === 'new' || raw.condition === 'used');
  check(raw.lego_retired === undefined || typeof raw.lego_retired === 'boolean');

  return {
    list: raw.list, kind: raw.kind, name: raw.name, quantity: raw.quantity, date: date(raw.date), condition: raw.condition,
    number: text(raw.number), element_id: text(raw.element_id), design_id: text(raw.design_id), color: text(raw.color),
    image_url: image(raw.image_url), fallback_image_url: image(raw.fallback_image_url),
    price: price(raw.price), lego_price: price(raw.lego_price), lego_date: date(raw.lego_date), lego_retired: raw.lego_retired,
  };
}

const STORE = 'items';

/**
 * Inventory and wishlist, kept in this browser only (IndexedDB).
 * Every method rejects when the browser refuses the storage.
 */
@Injectable({
  providedIn: 'root'
})
export class CollectionService {
  private readonly _items = signal<CollectionItem[]>([]);
  /** Newest first. */
  readonly items = this._items.asReadonly();
  private db?: Promise<IDBDatabase>;

  /** Reads the storage again: another tab may have changed it. */
  async load(): Promise<void> {
    const items = await this.run<CollectionItem[]>('readonly', store => store.getAll());
    this._items.set(items.reverse());
  }

  /** Adds the item, or updates it when it has an ID. */
  async save(item: CollectionItem): Promise<void> {
    if (item.id !== undefined) {
      // Shown at once, so that quick changes in a row never see an older value come back
      this._items.update(items => items.map(other => other.id === item.id ? item : other));
      await this.write(store => store.put(item));
      return;
    }
    const id = await this.write<IDBValidKey>(store => store.add(item));
    this._items.update(items => [{...item, id: id as number}, ...items]);
    // Without it, the browser may delete the data when it runs out of space
    navigator.storage?.persist?.().catch(() => undefined);
  }

  /** Updates the LEGO.com price of the saved copies of the item, and nothing else: another tab may have changed the rest. */
  async refreshLegoPrice(item: CollectionItem): Promise<void> {
    const {lego_price, lego_date, lego_retired} = item;
    if (!lego_date) return;
    await this.write(store => {
      const saved: IDBRequest<CollectionItem[]> = store.getAll();
      saved.onsuccess = () => saved.result
        .filter(other => isSameItem(other, item) && (other.lego_date ?? '') <= lego_date)
        .forEach(other => store.put({...other, lego_price, lego_date, lego_retired}));
    });
    await this.load();
  }

  async remove(item: CollectionItem): Promise<void> {
    await this.write(store => store.delete(item.id!));
    this._items.update(items => items.filter(other => other.id !== item.id));
  }

  /** Replaces everything, or changes nothing when it fails. */
  async replaceAll(items: CollectionItem[]): Promise<void> {
    await this.write(store => {
      store.clear();
      items.forEach(item => store.add(item));
    });
    await this.load();
  }

  /** Content of a backup file, oldest item first. */
  async backup(): Promise<string> {
    await this.load();
    const items = this._items().map(({id, ...item}) => item).reverse();
    return JSON.stringify({app: 'brickscanr', version: 1, items}, null, 2);
  }

  /** Shows what is really stored when a change fails. */
  private async write<T>(action: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
    try {
      return await this.run('readwrite', action);
    } catch (error) {
      await this.load().catch(() => undefined);
      throw error;
    }
  }

  private async run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
    this.db ??= this.open();
    const db = await this.db.catch(error => {
      this.db = undefined; // the next call tries again
      throw error;
    });
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      let request: IDBRequest<T> | void;
      transaction.oncomplete = () => resolve(request?.result as T);
      transaction.onabort = () => reject(transaction.error);
      try {
        request = action(transaction.objectStore(STORE));
      } catch (error) {
        transaction.abort(); // otherwise what was done so far is kept
        reject(error);
      }
    });
  }

  private open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('collection', 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, {keyPath: 'id', autoIncrement: true});
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        // The browser can close it, for example when the user clears the site's data
        request.result.onclose = () => this.db = undefined;
        resolve(request.result);
      };
    });
  }
}
