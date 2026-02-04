import { Component, Input } from '@angular/core';
import {ButtonDirective, ButtonIcon} from "primeng/button";
import {FormsModule} from "@angular/forms";
import {InputText} from "primeng/inputtext";
import {ProgressSpinner} from "primeng/progressspinner";
import {TranslatePipe} from "@ngx-translate/core";
import {NotificationUtilsService} from '@shared/services/notification-utils.service';
import {SetService} from '@core/api';
import {ActivatedRoute, Router} from '@angular/router';
import {finalize} from 'rxjs';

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
        TranslatePipe
    ],
  templateUrl: './search.component.html',
  styleUrl: './search.component.scss'
})
export class SearchComponent {
  @Input() enableFullUI: boolean = false;

  input: string = "";
  loading: boolean = false;
  status: STATUS = STATUS.DEFAULT;

  constructor(
    private toastService: NotificationUtilsService,
    private setService: SetService,
    private route: ActivatedRoute,
    private router: Router,
  ) { }

  isDisplayMinimal(): boolean {
    return !this.enableFullUI || this.status === STATUS.SINGLE || this.status === STATUS.MULTIPLE
  }

  isDisplayMaximal(): boolean {
    return this.enableFullUI && (this.status === STATUS.DEFAULT || this.status === STATUS.NO_RESULTS)
  }

  isDisplayNoResults(): boolean {
    return this.enableFullUI && this.status === STATUS.NO_RESULTS;
  }

  onSearch(optInput?: string): void {
    const searchValue = optInput ?? this.input;
    const trimmed = searchValue?.trim();

    if (!trimmed) {
      // Clear the URL query param if search is empty
      this.router.navigate([], { relativeTo: this.route, queryParams: { q: null }, replaceUrl: true });
      return;
    }

    this.loading = true;
    this.setService.searchSets(trimmed).pipe(
      finalize(() => {
        this.loading = false;
      })
    ).subscribe({
      next: results => {
        if (results && results.length === 1) {
          // Only one result found, load its details directly
          this.router.navigate(['/set', results[0].slug], {
            state: { id: results[0].id },
            replaceUrl: true
          });
          return
        }

        // Add ?q= to the URL only when no immediate navigation occurs
        this.router.navigate([], { relativeTo: this.route, queryParams: { q: trimmed }, replaceUrl: true });

        // No results found
        if (!results || results.length === 0) {
          this.status = STATUS.NO_RESULTS;
          return
        }

        // Multiple results found, display selection
        this.status = STATUS.MULTIPLE;
        // TODO : manipulate items data for display and selection
      },
      error: error => {
        this.toastService.showToastErrorWithTranslate('home.search.errors.set-search-failed', error);
      }
    });
  }

  protected readonly STATUS = STATUS;
}
