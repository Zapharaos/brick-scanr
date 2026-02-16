import {Component, Input} from '@angular/core';
import {Tag} from "primeng/tag";
import {TranslatePipe} from "@ngx-translate/core";
import {SetUtils} from '@shared/utils/set';
import {UtilsPrice} from '@core/api';
import {LocaleService} from '@core/services/locale.service';
import {PriceUtils} from '@shared/utils/price';
import {NgOptimizedImage} from '@angular/common';

@Component({
  selector: 'app-search-grid-set',
    imports: [
        Tag,
        TranslatePipe,
        NgOptimizedImage
    ],
  templateUrl: './search-grid-set.component.html',
  styleUrl: './search-grid-set.component.scss'
})
export class SearchGridSetComponent {

  @Input() item!: any;

  constructor(
    private localeService: LocaleService,
  ) {}

  formatPrice(price?: UtilsPrice): string {
    return PriceUtils.formatPrice(price, this.localeService.getXLocale());
  }

  protected readonly SetUtils = SetUtils;
}
