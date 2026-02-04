import {Component, Input, OnInit, signal} from '@angular/core';
import {ButtonDirective, ButtonIcon} from "primeng/button";
import {FormsModule} from "@angular/forms";
import {InputText} from "primeng/inputtext";
import {ProgressSpinner} from "primeng/progressspinner";
import {TranslatePipe} from "@ngx-translate/core";
import {NotificationUtilsService} from '@shared/services/notification-utils.service';
import {SetService} from '@core/api';
import {ActivatedRoute, Router} from '@angular/router';
import {finalize} from 'rxjs';
import {DataView} from 'primeng/dataview';
import {Tag} from 'primeng/tag';
import {NgClass, NgForOf} from '@angular/common';
import {SetUtils} from '@shared/utils/set';
import {PriceUtils} from '@shared/utils/price';
import {CurrencyService} from '@core/services/currency.service';
import {Divider} from 'primeng/divider';
import {SelectButton} from 'primeng/selectbutton';
import {ProgressBar} from 'primeng/progressbar';
import {Select} from 'primeng/select';
import {Skeleton} from 'primeng/skeleton';

export enum STATUS {
  DEFAULT = 'default',
  NO_RESULTS = 'no-results-found',
  SINGLE = 'single',
  MULTIPLE = 'multiple',
}

@Component({
  selector: 'app-search',
  imports: [
    ButtonDirective,
    ButtonIcon,
    FormsModule,
    InputText,
    ProgressSpinner,
    TranslatePipe,
    DataView,
    Tag,
    NgClass,
    NgForOf,
    Divider,
    SelectButton,
    ProgressBar,
    Select,
    Skeleton
  ],
  templateUrl: './search.component.html',
  styleUrl: './search.component.scss'
})
export class SearchComponent implements OnInit {
  @Input() enableFullUI: boolean = false;

  input: string = "";
  loading: boolean = false;
  private loadingTimer?: ReturnType<typeof setTimeout>;
  status: STATUS = STATUS.DEFAULT;

  // Dataview results
  results = signal<any>([]);
  protected readonly layoutOptions: string[] = ['list'];
  /*protected readonly layoutOptions: string[] = ['list', 'grid'];
  sortOptions!: SelectItem[];
  sortOrder!: number;
  sortField!: string;*/

  constructor(
    private toastService: NotificationUtilsService,
    private setService: SetService,
    private currencyService: CurrencyService,
    private route: ActivatedRoute,
    private router: Router,
  ) { }

  ngOnInit() {
    /*this.sortOptions = [
      { label: 'Price High to Low', value: '!price' },
      { label: 'Price Low to High', value: 'price' }
    ];*/
  }

  isDisplayMinimal(): boolean {
    return !this.enableFullUI || this.status === STATUS.SINGLE || this.status === STATUS.MULTIPLE
  }

  isDisplayMaximal(): boolean {
    return this.enableFullUI && (this.status === STATUS.DEFAULT || this.status === STATUS.NO_RESULTS)
  }

  isDisplayNoResults(): boolean {
    return this.enableFullUI && this.status === STATUS.NO_RESULTS;
  }

  isDisplayAllResults(): boolean {
    return this.enableFullUI && this.status === STATUS.MULTIPLE;
  }

  onSearch(optInput?: string): void {
    const searchValue = optInput ?? this.input;
    const trimmed = searchValue?.trim();

    if (!trimmed) {
      // Clear the URL query param if search is empty
      this.router.navigate([], { relativeTo: this.route, queryParams: { q: null }, replaceUrl: true });
      return;
    }

    this.results.set([]);
    this.clearLoadingTimer();
    this.loadingTimer = setTimeout(() => {
      if (this.results().length === 0) {
        this.loading = true;
      }
    }, 1000);

    this.setService.searchSets(trimmed).pipe(
      finalize(() => {
        this.loading = false;
      })
    ).subscribe({
      next: results => {
        if (results && results.length === 1) {
          // Only one result found, load its details directly
          this.navigateToSetPage(results[0]);
          return
        }

        // Add ?q= to the URL only when no immediate navigation occurs
        this.router.navigate([], {
          relativeTo: this.route,
          queryParams: {
            q: trimmed
          },
          replaceUrl: true
        });

        // No results found
        if (!results || results.length === 0) {
          this.status = STATUS.NO_RESULTS;
          return
        }

        console.log(results)

        // Multiple results found, display selection
        this.status = STATUS.MULTIPLE;
        this.results.set([...results]);
      },
      error: error => {
        this.toastService.showToastErrorWithTranslate('home.search.errors.set-search-failed', error);
      }
    });
  }

  private clearLoadingTimer(): void {
    if (this.loadingTimer) {
      clearTimeout(this.loadingTimer);
      this.loadingTimer = undefined;
    }
  }

  onClickResult(set: any): void {
    this.navigateToSetPage(set)
  }

  navigateToSetPage(set: any): void {
    this.clearLoadingTimer();
    this.router.navigate(['/set', set.slug], {
      state: { id: set.id },
      replaceUrl: true
    });
  }

  formatPrice(centAmount?: number, currency?: string): string {
    return PriceUtils.formatPrice(centAmount, currency, this.currencyService);
  }

  protected readonly STATUS = STATUS;
  protected readonly SetUtils = SetUtils;
  protected readonly PriceUtils = PriceUtils;
}
