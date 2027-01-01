import {Component, computed, DestroyRef, effect, inject, OnInit, signal, untracked} from '@angular/core';
import {takeUntilDestroyed, toObservable, toSignal} from '@angular/core/rxjs-interop';
import {FormsModule} from '@angular/forms';
import {ActivatedRoute, Router, RouterLink} from '@angular/router';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {Button, ButtonDirective} from 'primeng/button';
import {ConfirmDialog} from 'primeng/confirmdialog';
import {DataView} from 'primeng/dataview';
import {IconField} from 'primeng/iconfield';
import {InputIcon} from 'primeng/inputicon';
import {InputNumber} from 'primeng/inputnumber';
import {InputText} from 'primeng/inputtext';
import {Menu} from 'primeng/menu';
import {Select} from 'primeng/select';
import {SelectButton} from 'primeng/selectbutton';
import {Skeleton} from 'primeng/skeleton';
import {SearchService} from '@shared/services/search.service';
import {MenuItem, PrimeTemplate} from 'primeng/api';
import {filter, map, Subscription, switchMap, take, timeout} from 'rxjs';
import {BrickowlQuery, UtilsPrice} from '@core/api';
import {AnalyticsService} from '@core/services/analytics.service';
import {LocaleService} from '@core/services/locale.service';
import {ChartHoverComponent} from '@shared/components/chart-hover/chart-hover.component';
import {ComparisonTotalsComponent} from '@shared/components/comparison-totals/comparison-totals.component';
import {CollectionDialogComponent} from '@shared/components/collection-dialog/collection-dialog.component';
import {HistoryState, InventoryValueComponent} from '@shared/components/inventory-value/inventory-value.component';
import {ItemImageComponent} from '@shared/components/item-image/item-image.component';
import {BasicLayoutComponent} from '@shared/layouts/basic-layout/basic-layout.component';
import {CollectionItem, CollectionList, CollectionService, parseBackup, totalPaid} from '@shared/services/collection.service';
import {NotificationUtilsService} from '@shared/services/notification-utils.service';
import {comparePrices, Comparison, distinctQueries, legoOffer, Market, PRICE_SOURCES, PriceComparisonService, queryKey, totalBySource} from '@shared/services/price-comparison.service';
import {parseSearchType} from '@shared/services/search.service';
import {BrickUtils} from '@shared/utils/brick';
import {downloadBlob} from '@shared/utils/file';
import {differenceClass, EntryValue, entryValue, itemQueries, sparkline} from '@shared/utils/inventory-value';

/** Like the server, takes a LEGO.com price for unknown after 30 days. */
const LEGO_PRICE_MAX_AGE = 30 * 24 * 3600 * 1000;

type Sort = 'added' | 'value' | 'name' | 'date';

/** A shorter list can be read at a glance. */
const SEARCH_FROM = 6;

@Component({
  selector: 'app-collection',
  imports: [
    BasicLayoutComponent, Button, ChartHoverComponent, CollectionDialogComponent, ComparisonTotalsComponent, ConfirmDialog, DataView, FormsModule, IconField, InputIcon,
    ButtonDirective, InputNumber, InputText, InventoryValueComponent, ItemImageComponent, Menu, PrimeTemplate, RouterLink, Select, SelectButton, Skeleton, TranslatePipe,
  ],
  templateUrl: './collection.component.html',
})
export class CollectionComponent implements OnInit {
  private readonly collection = inject(CollectionService);
  private readonly toast = inject(NotificationUtilsService);
  private readonly translate = inject(TranslateService);
  protected readonly localeService = inject(LocaleService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly searchService = inject(SearchService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly prices = inject(PriceComparisonService);
  protected readonly analytics = inject(AnalyticsService);

  protected readonly rows = 25;
  protected readonly lists: CollectionList[] = ['inventory', 'wishlist'];
  /** List and kind are in the URL, to come back to the same view from an item. */
  protected readonly current = toSignal(this.route.queryParamMap.pipe(
    map((params): CollectionList => params.get('list') === 'wishlist' ? 'wishlist' : 'inventory')), {requireSync: true});
  protected readonly kind = toSignal(this.route.queryParamMap.pipe(
    map(params => parseSearchType(params.get('type')) ?? 'all')), {requireSync: true});
  protected readonly loaded = signal(false);
  protected readonly search = signal('');
  protected readonly sort = signal<Sort>('added');
  private readonly page = signal(0);
  /** Set whose page is being looked up. */
  protected readonly opening = signal<number | undefined>(undefined);
  private lookup?: Subscription;

  /** Content of the menu shown on small screens, for the page or for a wish. */
  protected menuItems: MenuItem[] = [];

  protected readonly all = this.collection.items;
  private readonly inList = computed(() => this.all().filter(({list}) => list === this.current()));
  protected readonly isEmpty = computed(() => this.inList().length === 0);
  protected readonly searchable = computed(() => this.inList().length >= SEARCH_FROM || this.search() !== '');
  protected readonly sortable = computed(() => this.inList().length > 1);
  /** Only useful with sets and bricks in the list. */
  protected readonly hasKinds = computed(() => this.kind() !== 'all' || new Set(this.inList().map(({kind}) => kind)).size > 1);
  protected readonly listed = computed(() => this.inList().filter(({kind}) => this.kind() === 'all' || kind === this.kind()));
  protected readonly found = computed(() => {
    const search = this.search().trim().toLowerCase();
    const found = this.listed().filter(({name, number, element_id, design_id, color}) =>
      [name, number, element_id, design_id, color].some(text => text?.toLowerCase().includes(search)));
    const sort = this.sort();
    if (sort === 'name') return found.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === 'date') return found.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
    if (sort === 'value') return found.sort((a, b) => this.amount(b) - this.amount(a));
    return found;
  });
  private readonly sortLabels = toSignal(this.translate.stream(
    ['collection.sort.added', 'collection.sort.name', 'collection.value.value', 'collection.date']), {initialValue: {} as Record<string, string>});
  protected readonly sortOptions = computed(() => {
    const options: {value: Sort; label: string}[] = [{value: 'added', label: 'collection.sort.added'}, {value: 'name', label: 'collection.sort.name'}];
    if (this.market()) options.push({value: 'value', label: 'collection.value.value'});
    if (this.current() === 'inventory') options.push({value: 'date', label: 'collection.date'});
    return options.map(({value, label}) => ({value, label: this.sortLabels()[label]}));
  });
  /** Stays on an existing page when the list gets shorter. */
  protected readonly first = computed(() =>
    Math.min(this.page(), Math.max(0, Math.ceil(this.found().length / this.rows) - 1)) * this.rows);
  protected readonly totals = computed(() => totalPaid(this.listed()));
  protected readonly unpriced = computed(() => this.listed().filter(({price}) => !price).length);

  protected readonly sources = PRICE_SOURCES;
  private readonly queries = computed(() => distinctQueries(this.all().flatMap(itemQueries)));
  /** Asked once there is an item to compare. */
  private readonly hasPrices = toSignal(toObservable(computed(() => this.queries().length > 0)).pipe(
    filter(Boolean), take(1), switchMap(() => this.prices.isAvailable())), {initialValue: false});
  protected readonly comparing = signal(false);
  protected readonly failed = signal(false);
  protected readonly market = signal<Market | undefined>(undefined);
  private readonly loadedHistory = signal<HistoryState>('idle');
  private readonly inventoryQueries = computed(() => distinctQueries(this.all().filter(({list}) => list === 'inventory').flatMap(itemQueries)));
  /** To load again once an item without its history joins the inventory. */
  protected readonly history = computed((): HistoryState => {
    const history = this.loadedHistory();
    return typeof history !== 'string' && this.inventoryQueries().some(query => !history.prices.has(queryKey(query))) ? 'idle' : history;
  });
  /** Items already asked for, whatever the answer. */
  private askedPrices = new Set<string>();
  private askedHistory = new Set<string>();
  private marketRequest?: Subscription;
  private historyRequest?: Subscription;
  protected readonly comparisons = computed(() => {
    const market = this.market();
    return new Map(market && this.listed().map((item): [number, Comparison] => {
      const recent = item.lego_date && Date.now() - Date.parse(item.lego_date) < LEGO_PRICE_MAX_AGE;
      return [item.id!, comparePrices(legoOffer(recent && !item.lego_retired ? item.lego_price : undefined), itemQueries(item), market, this.localeService.getCurrency())];
    }));
  });
  protected readonly sourceTotals = computed(() =>
    totalBySource(this.listed().map(({id, quantity}) => ({quantity, comparison: this.comparisons().get(id!)!})), this.localeService.getCurrency()));

  /** By ID, only for the inventory. */
  protected readonly values = computed(() => {
    const market = this.current() === 'inventory' ? this.market() : undefined;
    return new Map(market && this.listed().map((item): [number, EntryValue] => [item.id!, entryValue(item, market)]));
  });
  protected readonly entryValues = computed(() => [...this.values().values()]);

  protected readonly differenceClass = differenceClass;
  /** Price of each entry over time, by ID. */
  protected readonly trends = computed(() => {
    const history = this.history();
    if (typeof history === 'string') return new Map();
    return new Map(this.listed().flatMap(item => {
      const [query] = itemQueries(item);
      const trend = query && item.condition && sparkline(history.prices.get(queryKey(query))?.[item.condition]);
      if (!trend) return [];
      const {path, points} = trend;
      const price = (point: number) => this.formatValue(points[point].price, this.market()!.approximate);
      return [[item.id!, {
        path, points: points.map(({x, y}) => ({x, y: [y]})),
        label: this.translate.instant('collection.value.trend', {first: price(0), last: price(points.length - 1)}) as string,
        describe: (point: number) => ({title: this.formatDate(history.dates[points[point].day]), rows: [['Brick Owl', price(point)]] as [string, string][]}),
      }] as const];
    }));
  });

  /** Value in the inventory, lowest price in the wishlist. The unknown ones come last. */
  private amount({id}: CollectionItem): number {
    const comparison = this.comparisons().get(id!);
    return (this.current() === 'inventory' ? this.values().get(id!)?.value : comparison?.cheapest && comparison.offers[comparison.cheapest].amount) ?? -1;
  }

  constructor() {
    // At first, then when an item joins the collection or the inventory
    const isNew = (queries: BrickowlQuery[], asked: Set<string>) => queries.some(query => !asked.has(queryKey(query)));
    effect(() => {
      if (this.hasPrices() && isNew(this.queries(), this.askedPrices)) untracked(() => this.loadMarket());
    });
    effect(() => {
      if (this.market() && this.current() === 'inventory' && isNew(this.inventoryQueries(), this.askedHistory)) untracked(() => this.loadHistory());
    });
  }

  ngOnInit(): void {
    this.collection.load().catch(() => this.showError()).finally(() => this.loaded.set(true));
  }

  protected show(list: CollectionList, kind: string): void {
    this.cancelLookup();
    this.page.set(0);
    if (list !== this.current()) this.sort.set('added');
    this.router.navigate([], {
      queryParams: {list: list === 'wishlist' ? list : null, type: kind === 'all' ? null : kind},
      replaceUrl: true,
    });
  }

  protected loadMarket(): void {
    this.marketRequest?.unsubscribe();
    this.askedPrices = new Set(this.queries().map(queryKey));
    this.failed.set(false);
    this.comparing.set(true);
    this.marketRequest = this.prices.load(this.queries()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(market => {
      this.comparing.set(false);
      this.market.set(market);
      this.failed.set(!market);
    });
  }

  /** Much slower than the prices, which do not wait for it. */
  protected loadHistory(): void {
    this.historyRequest?.unsubscribe();
    this.askedHistory = new Set(this.inventoryQueries().map(queryKey));
    this.loadedHistory.set('loading');
    this.historyRequest = this.prices.loadHistory(this.inventoryQueries()).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(history => this.loadedHistory.set(history ?? 'failed'));
  }

  protected onSearch(search: string): void {
    this.page.set(0);
    this.search.set(search);
  }

  protected onSort(sort: Sort): void {
    this.page.set(0);
    this.sort.set(sort);
  }

  protected onPage(first: number): void {
    this.page.set(first / this.rows);
  }

  protected setQuantity(item: CollectionItem, quantity: number | null): void {
    if (quantity && quantity !== item.quantity) {
      this.collection.save({...item, quantity}).catch(() => this.showError());
    }
  }

  /** `opener` gets the focus back when the user gives up. */
  protected remove(item: CollectionItem, opener = document.activeElement as HTMLElement | null): void {
    this.toast.showDeleteConfirmation(
      () => this.collection.remove(item).catch(() => this.showError()),
      () => setTimeout(() => opener?.focus()), // once the dialog is closed
      this.translate.instant('collection.remove-message', {name: item.name}),
    );
  }

  protected openPageMenu(event: Event, menu: Menu, file: HTMLInputElement): void {
    this.menuItems = [
      {label: this.translate.instant('collection.import.label'), icon: 'pi pi-upload', command: () => file.click()},
      {label: this.translate.instant('actions.export'), icon: 'pi pi-download', disabled: this.all().length === 0, command: () => this.exportFile()},
    ];
    menu.toggle(event);
  }

  protected openWishMenu(event: Event, menu: Menu, item: CollectionItem, dialog: CollectionDialogComponent): void {
    const opener = event.currentTarget as HTMLElement;
    this.menuItems = [
      {label: this.translate.instant('collection.edit-quantity'), icon: 'pi pi-pencil', command: () => dialog.open(item, true)},
      {label: this.translate.instant('collection.remove'), icon: 'pi pi-trash', command: () => this.remove(item, opener)},
    ];
    menu.toggle(event);
  }

  protected async exportFile(): Promise<void> {
    try {
      const day = new Date().toISOString().slice(0, 10);
      downloadBlob(new Blob([await this.collection.backup()], {type: 'application/json'}), `brickscanr-${day}.json`);
    } catch {
      this.showError();
    }
  }

  protected async importFile(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = ''; // the same file can be chosen again
    if (!file) return;

    let items: CollectionItem[];
    try {
      items = parseBackup(await file.text());
      await this.collection.load(); // another tab may have added items since
    } catch {
      this.toast.showToastErrorWithTranslate('collection.import.invalid');
      return;
    }

    const replace = () => this.collection.replaceAll(items).then(
      () => this.toast.showToastSuccessWithTranslate('collection.import.done'),
      () => this.showError());
    if (this.all().length === 0) {
      await replace();
      return;
    }
    this.toast.showYesNoConfirmationDialog(
      this.translate.instant('collection.import.message', {current: this.all().length, count: items.length}),
      this.translate.instant('collection.import.title'),
      replace,
    );
  }

  protected brickLink(item: CollectionItem): string[] {
    return BrickUtils.link(this.localeService.getUrlPath(), item.element_id ? 'element' : 'design', (item.element_id ?? item.design_id)!);
  }

  /** Set pages disappear with the server's cache, a search always finds the set: for new tabs, and when the lookup fails. */
  protected searchUrl(item: CollectionItem): string {
    return `/${this.localeService.getUrlPath()}?q=${encodeURIComponent(item.number!)}&type=set`;
  }

  /** Searches for the set, which also puts it back in the server's cache, then opens its page. */
  protected openSet(event: MouseEvent, item: CollectionItem): void {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return; // new tab, window or download
    event.preventDefault();
    if (this.opening() === item.id) return;

    this.cancelLookup();
    this.opening.set(item.id);
    const open = (slug?: string) => {
      this.opening.set(undefined);
      if (slug) {
        this.router.navigate(['/' + this.localeService.getUrlPath(), 'set', slug]);
      } else {
        this.router.navigateByUrl(this.searchUrl(item));
      }
    };
    this.lookup = this.searchService.findSet(item.number!).pipe(timeout(10_000), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: open,
      error: () => open(),
    });
  }

  private cancelLookup(): void {
    this.lookup?.unsubscribe();
    this.opening.set(undefined);
  }

  protected formatValue(amount: number | undefined, approximate: boolean, sign?: 'exceptZero'): string {
    return this.prices.format({amount, currency: this.market()!.currency, approximate}, sign) ?? this.translate.instant('brick.status.unknown');
  }

  protected formatPrice(price: UtilsPrice): string {
    // Not PriceUtils: here 0 is a price, for a gift
    return new Intl.NumberFormat(this.localeService.getXLocale(), {style: 'currency', currency: price.currency_code, minimumFractionDigits: 2})
      .format(price.cent_amount! / 100);
  }

  protected formatDate(date: string): string {
    return this.localeService.formatDate(new Date(date + 'T00:00'));
  }

  private showError(): void {
    this.toast.showToastErrorWithTranslate('collection.error');
  }
}
