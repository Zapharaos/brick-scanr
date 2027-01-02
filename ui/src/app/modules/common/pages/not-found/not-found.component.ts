import { Component } from '@angular/core';
import {BasicLayoutComponent} from '@shared/layouts/basic-layout/basic-layout.component';
import {NgOptimizedImage} from '@angular/common';
import {Button} from 'primeng/button';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {Router} from '@angular/router';
import {SearchbarComponent} from '@shared/components/search/search.component';
import {LocaleService} from '@core/services/locale.service';

@Component({
  selector: 'app-not-found',
  imports: [
    BasicLayoutComponent,
    NgOptimizedImage,
    Button,
    SearchbarComponent,
    TranslatePipe
  ],
  templateUrl: './not-found.component.html',
  styleUrl: './not-found.component.scss'
})
export class NotFoundComponent {
  protected readonly logoPath = "assets/img/logo_404.svg";

  /** Translation key: a page may say what was not found. */
  protected readonly message: string;

  constructor(
    private router: Router,
    private localeService: LocaleService,
  ) {
    this.message = router.getCurrentNavigation()?.extras.state?.['notFound'] ?? 'shared.not-found.message';
  }

  home() {
    this.router.navigate([this.localeService.getUrlPath()]);
  }
}
