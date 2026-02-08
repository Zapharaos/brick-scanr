import {Component, EventEmitter, Input, OnInit, Output, OnChanges, SimpleChanges} from '@angular/core';
import {TranslateModule, TranslateService} from "@ngx-translate/core";
import {FormsModule} from "@angular/forms";
import {Select} from "primeng/select";
import {ToggleSwitch} from "primeng/toggleswitch";
import {LocaleService} from "@core/services/locale.service";
import {Dialog} from "primeng/dialog";
import {Router} from '@angular/router';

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
export class SettingsDialogComponent implements OnInit, OnChanges {

  @Input() visible: boolean = false;
  @Output() visibleChange = new EventEmitter<boolean>();

  darkMode: boolean = false;
  selectedLocale: string = '';
  private pendingLocaleChange: string | null = null;

  constructor(private translateService: TranslateService,
              private localeService: LocaleService,
              private router: Router) {
  }

  ngOnInit(): void {
    // Check if dark theme is already applied
    const theme = localStorage.getItem('theme');
    this.darkMode = theme === 'dark';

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
    // Get current URL and extract the path after the locale
    const currentUrl = this.router.url;
    const urlSegments = currentUrl.split('/').filter(segment => segment.length > 0);

    // Remove the first segment (current locale)
    const pathAfterLocale = urlSegments.slice(1);

    // Build new path
    let newPath = `/${urlPath}`;
    if (pathAfterLocale.length > 0) {
      newPath += `/${pathAfterLocale.join('/')}`;
    }

    // Navigate to new locale URL
    this.router.navigateByUrl(newPath).then(() => {
      // Update translation service to use the new translation file
      const translationFile = this.localeService.getTranslationFile();
      this.translateService.use(translationFile);
    });
  }
}
