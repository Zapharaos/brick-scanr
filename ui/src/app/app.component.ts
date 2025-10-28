import {Component, OnInit} from '@angular/core';
import { RouterOutlet } from '@angular/router';
import {PrimeNG} from "primeng/config";
import {TranslateService} from "@ngx-translate/core";
import {LocaleService} from "@core/services/locale.service";

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss'
})
export class AppComponent implements OnInit {
  constructor(private config: PrimeNG,
              private translateService: TranslateService,
              private localeService: LocaleService) {
  }

  ngOnInit() {
    this.translateService.get('primeng').subscribe(res => this.config.setTranslation(res));

    // set theme
    const theme = localStorage.getItem('theme');
    if (theme && theme === 'dark-theme') {
      document.documentElement.classList.add('dark');
    }

    // set language
    const localeCode = this.localeService.getLocale(this.translateService);
    this.handleLocaleChange(localeCode);

    window.addEventListener('storage', (event) => {
      if (event.key === 'theme') {
        const theme = event.newValue;
        if (theme === 'dark-theme') {
          document.documentElement.classList.add('dark');
        } else {
          document.documentElement.classList.remove('dark');
        }
      } else if (event.key === this.localeService.localStorageKey) {
        this.handleLocaleChange(event.newValue);
      }
    });

  }

  handleLocaleChange(localeCode: string | null) {
    if (localeCode) {
      // Set translation language
      this.translateService.use(localeCode);
    }
  }
}
