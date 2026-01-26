import { Component } from '@angular/core';
import {BasicLayoutComponent} from '@shared/layouts/basic-layout/basic-layout.component';
import {InputText} from 'primeng/inputtext';
import {FormsModule} from '@angular/forms';
import {Button, ButtonDirective, ButtonIcon} from 'primeng/button';
import {TranslatePipe} from "@ngx-translate/core";
import {finalize} from 'rxjs';
import {NotificationUtilsService} from '@shared/services/notification-utils.service';
import {SetService as WsSetService} from '@shared/services/set.service';
import {PriceUtils} from '@shared/utils/price';
import {TableModule} from 'primeng/table';
import {IconField} from 'primeng/iconfield';
import {InputIcon} from 'primeng/inputicon';
import {CurrencyService} from '@core/services/currency.service';
import {SetSet} from '../../api/model/setSet';
import {SetService} from '../../api/api/set.service';
import {BrickUtils} from '@shared/utils/brick';
import {ProgressBar} from 'primeng/progressbar';
import {Tag} from 'primeng/tag';
import {ProgressSpinner} from 'primeng/progressspinner';

export enum ViewMode {
  DEFAULT = 'default',
  SETS = 'sets',
  NO_SETS_FOUND = 'no-sets-found',
  INVENTORY = 'inventory',
}

@Component({
  selector: 'app-home',
  imports: [
    BasicLayoutComponent,
    InputText,
    FormsModule,
    ButtonDirective,
    ButtonIcon,
    TranslatePipe,
    TableModule,
    IconField,
    InputIcon,
    Button,
    ProgressBar,
    Tag,
    ProgressSpinner,
  ],
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss'
})
export class HomeComponent {
  ViewMode = ViewMode; // Expose enum to template
  viewMode: ViewMode = ViewMode.DEFAULT;
  searchTerm: string = '';
  searchLoading: boolean = false;

  // TODO : keep query in URL + set in memory
  // TODO : show a button if set loaded upon currency change to reload prices

  set: SetSet | undefined = undefined;
  ws: string = '';

  constructor(
    private toastService: NotificationUtilsService,
    private setService: SetService,
    private currencyService: CurrencyService,
    protected wsSetService: WsSetService,
  ) {}

  isViewModeDefault(): boolean {
    return this.viewMode === ViewMode.DEFAULT ||
      this.viewMode === ViewMode.NO_SETS_FOUND;
  }

  isViewMode(mode: ViewMode): boolean {
    return this.viewMode === mode;
  }

  getSet(): SetSet | undefined {
    return this.set ?? this.wsSetService.getSet()
  }

  onSearch(): void {
    if (this.searchTerm?.trim()) {

      this.searchLoading = true;
      this.setService.searchSets(this.searchTerm).pipe(
        finalize(() => {
          this.searchLoading = false;
        })
      ).subscribe({
        next: sets => {
          // No sets found
          if (!sets || sets.length === 0) {
            this.viewMode = ViewMode.NO_SETS_FOUND;
            return
          }

          // Multiple sets found, display selection
          if (sets.length > 1) {
            this.viewMode = ViewMode.SETS;
            // TODO : manipulate items data for display and selection
            return
          }

          // Only one set found, load its details directly
          this.fetchDetails(sets[0]);
        },
        error: error => {
          this.toastService.showToastErrorWithTranslate('home.search.errors.set-search-failed', error);
        }
      });
    }
  }

  fetchDetails(item: SetSet): void {
    this.viewMode = ViewMode.INVENTORY

    this.setService.fetchSetDetails(item.id!).subscribe({
      next: res => {
        // Set details fetching completed
        if (res.completed) {
          this.toastService.showToastSuccessWithTranslate('home.search.success.set-completed');
          this.set = res.set
          return;
        }

        // Reset any previous usage of the set
        this.set = undefined

        // Set details still processing
        this.ws = res.websocket_id || '';
        this.wsSetService.init(this.ws);
      },
      error: error => {
        this.toastService.showToastErrorWithTranslate('home.search.errors.set-details-failed', error);
        this.viewMode = ViewMode.DEFAULT;
      }
    });
  }

  formatPrice(centAmount: number | undefined, currency: string | undefined): string {
    return PriceUtils.formatPrice(centAmount, currency, this.currencyService);
  }

  protected readonly BrickUtils = BrickUtils;
}
