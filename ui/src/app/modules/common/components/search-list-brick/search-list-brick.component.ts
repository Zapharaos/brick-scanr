import {Component, Input} from '@angular/core';
import {LocaleService} from '@core/services/locale.service';
import {UtilsPrice} from '@core/api';
import {PriceUtils} from '@shared/utils/price';
import {Tag} from 'primeng/tag';
import {TranslatePipe} from '@ngx-translate/core';
import {BrickUtils} from '@shared/utils/brick';
import {NgOptimizedImage} from '@angular/common';

@Component({
  selector: 'app-search-list-brick',
  imports: [
    Tag,
    TranslatePipe,
    NgOptimizedImage
  ],
  templateUrl: './search-list-brick.component.html',
  styleUrl: './search-list-brick.component.scss'
})
export class SearchListBrickComponent {
  @Input() item!: any;

  constructor(
    private localeService: LocaleService,
  ) {}

  formatPrice(price?: UtilsPrice): string {
    return PriceUtils.formatPrice(price, this.localeService.getXLocale());
  }

  protected readonly BrickUtils = BrickUtils;
}
