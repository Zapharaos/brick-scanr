import {Component, OnInit} from '@angular/core';
import { RouterOutlet } from '@angular/router';
import {PrimeNG} from "primeng/config";
import {TranslateService} from "@ngx-translate/core";
import {LocaleService} from "@core/services/locale.service";
import {Toast} from 'primeng/toast';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Toast],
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
    if (theme && theme === 'dark') {
      document.documentElement.classList.add('dark');
    }

    // Set initial translation language based on current locale config
    const translationFile = this.localeService.getTranslationFile();
    this.translateService.use(translationFile);
  }
}
