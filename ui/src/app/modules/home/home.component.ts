import { Component } from '@angular/core';
import {BasicLayoutComponent} from '@shared/layouts/basic-layout/basic-layout.component';
import {InputText} from 'primeng/inputtext';
import {FormsModule} from '@angular/forms';
import {Button, ButtonDirective, ButtonIcon} from 'primeng/button';
import {TranslatePipe} from "@ngx-translate/core";
import {SetService, SetSet, SetBrick} from '../../api';
import {finalize} from 'rxjs';
import {NotificationUtilsService} from '@shared/services/notification-utils.service';
import {CurrencyService} from '@core/services/currency.service';
import {LocaleService} from '@core/services/locale.service';
import {PriceUtils} from '@shared/utils/price';
import {TableModule} from 'primeng/table';
import {IconField} from 'primeng/iconfield';
import {InputIcon} from 'primeng/inputicon';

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
  ],
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss'
})
export class HomeComponent {
  ViewMode = ViewMode; // Expose enum to template
  viewMode: ViewMode = ViewMode.DEFAULT;
  searchTerm: string = '';
  loading: boolean = false; // TODO : loading animation

  // TODO : colonne URL vers pickabrick
  // TODO : bouton pour afficher uniquement les pièces manquantes
  // TODO : handle currency changes : server side ? client side?

  set: SetSet | undefined = undefined;
  ws: string = '';

  constructor(
    private toastService: NotificationUtilsService,
    private setService: SetService,
    private currencyService: CurrencyService,
    private localeService: LocaleService
  ) {}

  isViewModeDefault(): boolean {
    return this.viewMode === ViewMode.DEFAULT ||
      this.viewMode === ViewMode.NO_SETS_FOUND;
  }

  isViewMode(mode: ViewMode): boolean {
    return this.viewMode === mode;
  }

  onSearch(): void {
    if (this.searchTerm?.trim()) {

      this.loading = true;
      this.setService.searchSets(this.searchTerm).pipe(
        finalize(() => {
          this.loading = false;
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
    this.loading = true;

    this.setService.fetchSetDetails(item.id!).subscribe({
      next: res => {
        // Set details fetching completed
        if (res.completed) {
          this.loading = false;
          this.toastService.showToastSuccessWithTranslate('home.search.success.set-completed');
          this.set = res.set
          return;
        }

        // Set details still processing
        this.toastService.showToastSuccessWithTranslate('home.search.success.set-loading-started');
        this.ws = res.websocket_id || '';
      },
      error: error => {
        this.toastService.showToastErrorWithTranslate('home.search.errors.set-details-failed', error);
        this.viewMode = ViewMode.DEFAULT;
      }
    });
  }

  formatBrickIdsForDisplay(brick: SetBrick): string {
    const ids: Array<string | number> = Array.isArray(brick.ids) ? brick.ids : [];
    const filtered = ids.filter(id => id !== brick.main_id)
    return filtered.map(id => `${id}`).join(', ');
  }

  formatPrice(centAmount: number | undefined): string {
    return PriceUtils.formatPrice(centAmount, this.currencyService, this.localeService);
  }
}
