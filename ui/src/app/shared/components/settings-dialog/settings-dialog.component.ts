import {Component, EventEmitter, Input, OnInit, Output, OnChanges, SimpleChanges} from '@angular/core';
import {TranslateModule} from "@ngx-translate/core";
import {FormsModule} from "@angular/forms";
import {Select} from "primeng/select";
import {SelectButton} from "primeng/selectbutton";
import {LocaleService} from "@core/services/locale.service";
import {Dialog} from "primeng/dialog";
import {Router} from '@angular/router';
import {PrimeTemplate} from 'primeng/api';
import {ThemeUtils} from '@shared/utils/theme';
import {AnalyticsService} from '@core/services/analytics.service';

@Component({
  selector: 'app-settings-dialog',
  imports: [
    TranslateModule,
    FormsModule,
    Select,
    SelectButton,
    Dialog,
    PrimeTemplate
  ],
  templateUrl: './settings-dialog.component.html',
  styleUrl: './settings-dialog.component.scss'
})
export class SettingsDialogComponent implements OnInit, OnChanges {

  @Input() visible: boolean = false;
  @Output() visibleChange = new EventEmitter<boolean>();

  themeMode: string = 'system';
  themeOptions = [
    { label: 'shared.settings-dialog.light', value: 'light', icon: 'pi pi-sun' },
    { label: 'shared.settings-dialog.dark', value: 'dark', icon: 'pi pi-moon' },
    { label: 'shared.settings-dialog.system', value: 'system', icon: 'pi pi-desktop' }
  ];
  selectedLocale: string = '';
  private pendingLocaleChange: string | null = null;

  constructor(private localeService: LocaleService,
              private router: Router,
              private analytics: AnalyticsService) {
  }

  ngOnInit(): void {
    // Get theme from localStorage, default to 'system'
    this.themeMode = ThemeUtils.get();

    // Apply the theme
    ThemeUtils.apply(this.themeMode);

    // Set current locale from service
    this.selectedLocale = this.localeService.getUrlPath();
  }

  ngOnChanges(changes: SimpleChanges): void {
    // When dialog becomes visible, update selected locale to current one
    if (changes['visible'] && changes['visible'].currentValue === true) {
      this.selectedLocale = this.localeService.getUrlPath();
      this.pendingLocaleChange = null; // Clear any pending changes
    }
  }
  // Get available locales for the template
  get availableLocales() {
    return this.localeService.getAvailableLocales();
  }

  onThemeChange(): void {
    ThemeUtils.setAndApply(this.themeMode);
    this.analytics.track('theme-change', { theme: this.themeMode });
  }

  changeLocale(urlPath: string): void {
    // Store the pending locale change instead of navigating immediately
    this.pendingLocaleChange = urlPath;
  }

  onDialogHide() {
    this.visible = false;
    this.visibleChange.emit(false);

    // Apply pending locale change if any
    if (this.pendingLocaleChange && this.pendingLocaleChange !== this.localeService.getUrlPath()) {
      this.applyLocaleChange(this.pendingLocaleChange);
    }

    // Reset pending change
    this.pendingLocaleChange = null;
  }

  private applyLocaleChange(urlPath: string): void {
    this.analytics.track('locale-change', { to: urlPath });
    // Full reload: prices, names and translations all depend on the region
    window.location.assign(this.router.url.replace(/^\/[^/?#]+/, `/${urlPath}`));
  }
}
