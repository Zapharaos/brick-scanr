import {Component, EventEmitter, Input, OnInit, Output} from '@angular/core';
import {TranslateModule, TranslateService} from "@ngx-translate/core";
import {FormsModule} from "@angular/forms";
import {Select} from "primeng/select";
import {ToggleSwitch} from "primeng/toggleswitch";
import {LocaleService, DEFAULT_LOCALE} from "@core/services/locale.service";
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

  constructor(private translateService: TranslateService,
              private localeService: LocaleService) {
  }

  ngOnInit(): void {
    // Check if dark theme is already applied
    const theme = localStorage.getItem('theme');
    this.darkMode = theme === 'dark-theme';

    // Set language using determined locale
    this.selectedLocale = this.localeService.getLocale(this.translateService)
  }

  // Get available locales for the template
  get availableLocales() {
    return this.localeService.getAvailableLocales();
  }

  toggleTheme(): void {
    const element = document.querySelector('html');
    if (!element) {
      return;
    }
    this.darkMode = !this.darkMode;
    element.classList.toggle('dark');

    if (this.darkMode) {
      localStorage.setItem('theme', 'dark-theme');
    } else {
      localStorage.setItem('theme', 'light-theme');
    }
  }

  changeLanguage(languageCode: string): void {
    // Use the new method that automatically loads Angular locale data
    this.localeService.setLocaleWithAngularSupport(languageCode).then(() => {
      // Apply the locale to the translation service
      this.translateService.use(languageCode);
    });
  }

  onDialogHide() {
    this.visible = false;
    this.visibleChange.emit(false);
  }
}
