import {Component, OnInit, PLATFORM_ID, inject} from '@angular/core';
import {isPlatformBrowser} from '@angular/common';
import { RouterOutlet } from '@angular/router';
import {PrimeNG} from "primeng/config";
import {TranslateService} from "@ngx-translate/core";
import {LocaleService} from "@core/services/locale.service";
import {SeoService} from "@core/services/seo.service";
import {ScrollService} from "@core/services/scroll.service";
import {AnalyticsService} from "@core/services/analytics.service";
import {Toast} from 'primeng/toast';
import {ThemeUtils} from '@shared/utils/theme';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Toast],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss'
})
export class AppComponent implements OnInit {
  readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  constructor(private config: PrimeNG,
              private translateService: TranslateService,
              private localeService: LocaleService,
              private seo: SeoService,
              private analytics: AnalyticsService,
              private scroll: ScrollService) {
  }

  ngOnInit() {
    // Load and apply theme on app initialization
    ThemeUtils.loadAndApply()

    // Set initial translation language based on current locale config
    const translationFile = this.localeService.getTranslationFile();
    this.translateService.use(translationFile);

    // setTranslation would drop the labels which are not in our files
    this.translateService.stream('primeng').subscribe(({aria}) => aria
      && this.config.setTranslation({aria: {...this.config.translation.aria, ...aria}}));

    if (this.isBrowser) this.scroll.init();

    // Meta/OG/canonical/hreflang per route (subscribes to navigation).
    this.seo.init();

    // Injects the umami tracking script (browser-only; no-op if config empty).
    this.analytics.init();
  }
}
