import {Component, Input} from '@angular/core';
import {Tag} from "primeng/tag";
import {TranslatePipe} from "@ngx-translate/core";
import {SetUtils} from "@shared/utils/set";
import {UtilsPrice} from '@core/api';
import {PriceUtils} from '@shared/utils/price';
import {LocaleService} from '@core/services/locale.service';
import {NgOptimizedImage} from '@angular/common';

@Component({
  selector: 'app-search-list-set',
    imports: [
        Tag,
        TranslatePipe,
        NgOptimizedImage
    ],
  templateUrl: './search-list-set.component.html',
  styleUrl: './search-list-set.component.scss'
})
export class SearchListSetComponent {

  @Input() item!: any;

  constructor(
    private localeService: LocaleService,
  ) {}

  formatPrice(price?: UtilsPrice): string {
    return PriceUtils.formatPrice(price, this.localeService.getXLocale());
  }

  protected readonly SetUtils = SetUtils;
}
