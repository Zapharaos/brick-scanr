import {Component, EventEmitter, Input, OnInit, Output} from '@angular/core';
import {TranslateModule, TranslateService} from "@ngx-translate/core";
import {FormsModule} from "@angular/forms";
import {Select} from "primeng/select";
import {ToggleSwitch} from "primeng/toggleswitch";
import {LocaleService, DEFAULT_LOCALE} from "@core/services/locale.service";
import {CurrencyService, DEFAULT_CURRENCY} from "@core/services/currency.service";
import {Dialog} from "primeng/dialog";

@Component({
  selector: 'app-settings-dialog',
  imports: [
    TranslateModule,
    FormsModule,
    Select,
    ToggleSwitch,
    Dialog
  ],
  templateUrl: './settings-dialog.component.html',
  styleUrl: './settings-dialog.component.scss'
})
export class SettingsDialogComponent implements OnInit {

  @Input() visible: boolean = false;
  @Output() visibleChange = new EventEmitter<boolean>();

  darkMode: boolean = false;
  selectedLocale: string = DEFAULT_LOCALE;
  selectedCurrency: string = DEFAULT_CURRENCY;

  constructor(private translateService: TranslateService,
              private localeService: LocaleService,
              private currencyService: CurrencyService) {
  }

  ngOnInit(): void {
    // Check if dark theme is already applied
    const theme = localStorage.getItem('theme');
    this.darkMode = theme === 'dark';

    // Set language using determined locale
    this.selectedLocale = this.localeService.getLocale(this.translateService)

    // Set currency
    this.selectedCurrency = this.currencyService.getCurrency();
  }

  // Get available locales for the template
  get availableLocales() {
    return this.localeService.getAvailableLocales();
  }

  // Get available currencies for the template
  get availableCurrencies() {
    return this.currencyService.getAvailableCurrencies();
  }

  toggleTheme(): void {
    const element = document.querySelector('html');
    if (!element) {
      return;
    }
    element.classList.toggle('dark');

    if (this.darkMode) {
      localStorage.setItem('theme', 'dark');
    } else {
      localStorage.setItem('theme', 'light');
    }
  }

  changeLanguage(languageCode: string): void {
    // Use the new method that automatically loads Angular locale data
    this.localeService.setLocaleWithAngularSupport(languageCode).then(() => {
      // Apply the locale to the translation service
      this.translateService.use(languageCode);
    });
  }

  changeCurrency(currencyCode: string): void {
    this.currencyService.setCurrency(currencyCode);
  }

  onDialogHide() {
    this.visible = false;
    this.visibleChange.emit(false);
  }
}
