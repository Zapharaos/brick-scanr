import {Component, Input, Output, EventEmitter, OnInit, OnDestroy} from '@angular/core';
import {ButtonDirective, ButtonIcon} from "primeng/button";
import {FormsModule} from "@angular/forms";
import {InputText} from "primeng/inputtext";
import {ProgressSpinner} from "primeng/progressspinner";
import {TranslatePipe} from "@ngx-translate/core";
import {NotificationUtilsService} from '@shared/services/notification-utils.service';
import {ActivatedRoute, Router} from '@angular/router';
import {Subscription} from 'rxjs';
import {SearchService} from '@shared/services/search.service';
import {LocaleService} from '@core/services/locale.service';

@Component({
  selector: 'app-searchbar',
  imports: [
    ButtonDirective,
    ButtonIcon,
    FormsModule,
    InputText,
    ProgressSpinner,
    TranslatePipe,
  ],
  templateUrl: './search.component.html',
  styleUrl: './search.component.scss'
})
export class SearchbarComponent implements OnInit, OnDestroy {
  @Input() placeholder: string = 'home.search.placeholder';
  @Input() autoNavigate: boolean = true;
  @Output() searchStart = new EventEmitter<string>();
  @Output() loadingChange = new EventEmitter<boolean>();
  /** Emits progress as { done, total } during WebSocket streaming (done===total means complete) */
  @Output() wsProgress = new EventEmitter<{ done: number; total: number } | null>();

  input: string = "";
  loading: boolean = false;
  private loadingTimer?: ReturnType<typeof setTimeout>;
  private searchSubscription?: Subscription;
  /** Set to true after the first WS error to prevent infinite retry loops */
  private wsRetried: boolean = false;

  constructor(
    private toastService: NotificationUtilsService,
    private searchService: SearchService,
    private route: ActivatedRoute,
    private router: Router,
    private localeService: LocaleService,
  ) { }

  ngOnInit() {
    // Initialize input from query params if present and clear when removed
    this.route.queryParams.subscribe(params => {
      const q = params['q'];
      this.input = q || '';
    });
  }

  ngOnDestroy() {
    this.clearLoadingTimer();
    if (this.searchSubscription) {
      this.searchSubscription.unsubscribe();
    }
    // Do NOT disconnect/cancel the WS here — the service owns it and must keep it
    // alive across navigation so that batch packets are not lost.
  }

  onSearch(optInput?: string): void {
    const searchValue = optInput ?? this.input;
    const trimmed = searchValue?.trim();

    if (!trimmed) {
      // Clear the URL query param if search is empty and navigate to home
      this.router.navigate([this.localeService.getUrlPath()], {
        queryParams: { q: null },
        replaceUrl: true
      });
      return;
    }

    // Emit search start event to parent component
    this.searchStart.emit(trimmed);

    this.clearLoadingTimer();
    this.loadingTimer = setTimeout(() => {
      this.loading = true;
      this.loadingChange.emit(true); // Notify parent of loading state
    }, 1000);

    // Unsubscribe from previous search if any
    if (this.searchSubscription) {
      this.searchSubscription.unsubscribe();
    }
    this.wsRetried = false;

    this.searchSubscription = this.searchService.search(trimmed).subscribe({
      next: ({ loading, results, status, websocketId }) => {
        if (websocketId) {
          // Hand off the full WS lifecycle to the service singleton so it survives navigation.
          this._openSearchWebSocket(websocketId, trimmed);
          return;
        }

        if (loading !== undefined && !loading) {
          this.clearLoadingTimer();
          this.loading = false;
          this.loadingChange.emit(false); // Notify parent loading is done
        }

        // Handle navigation if enabled and we have a status
        if (this.autoNavigate && status && results) {
          this.searchService.handleSearchNavigation(status, results, trimmed);
        }
      },
      error: error => {
        this.clearLoadingTimer();
        this.loading = false;
        this.loadingChange.emit(false); // Notify parent loading is done
        this.toastService.showToastErrorWithTranslate('home.search.errors.failed', error);
      }
    });
  }

  private _openSearchWebSocket(websocketId: string, query: string): void {
    // Delegate entirely to the service — it holds the subscription so navigation
    // of this component cannot tear down the WebSocket stream prematurely.
    this.searchService.runSearchWebSocket(websocketId, query, this.autoNavigate, {
      onProgress: p => this.wsProgress.emit(p),
      onLoadingDone: () => {
        this.clearLoadingTimer();
        this.loading = false;
        this.loadingChange.emit(false);
      },
      onError: err => {
        if (!this.wsRetried) {
          this.wsRetried = true;
          console.warn('[Search WS] Connection failed — retrying search for:', query);
          this.onSearch(query);
        } else {
          this.toastService.showToastErrorWithTranslate('home.search.errors.failed', err);
        }
      },
    });
  }

  private clearLoadingTimer(): void {
    if (this.loadingTimer) {
      clearTimeout(this.loadingTimer);
      this.loadingTimer = undefined;
    }
  }
}
