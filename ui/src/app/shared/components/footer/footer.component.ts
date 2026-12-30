import { Component } from '@angular/core';
import {TranslatePipe} from "@ngx-translate/core";
import {RouterLink} from "@angular/router";
import {LocaleService} from "@core/services/locale.service";

@Component({
  selector: 'app-footer',
  imports: [
    TranslatePipe,
    RouterLink,
  ],
  templateUrl: './footer.component.html',
  styleUrl: './footer.component.scss'
})
export class FooterComponent {
  protected readonly logoPath = "assets/img/logo.svg";
  protected readonly year = new Date().getFullYear();

  constructor(private localeService: LocaleService) {}

  /** Current locale URL segment, so footer links stay on the active language. */
  protected get locale(): string {
    return this.localeService.getUrlPath();
  }
}
