import {Component, Input, ViewChild, ElementRef, AfterViewInit, signal} from '@angular/core';
import {LocaleService} from '@core/services/locale.service';
import {UtilsPrice} from '@core/api';
import {PriceUtils} from '@shared/utils/price';
import {Tag} from 'primeng/tag';
import {Tooltip} from 'primeng/tooltip';
import {TranslatePipe} from '@ngx-translate/core';
import {BrickUtils} from '@shared/utils/brick';
import {ItemImageComponent} from '@shared/components/item-image/item-image.component';

@Component({
  selector: 'app-search-list-brick',
  imports: [
    Tag,
    Tooltip,
    TranslatePipe,
    ItemImageComponent
  ],
  templateUrl: './search-list-brick.component.html',
  styleUrl: './search-list-brick.component.scss'
})
export class SearchListBrickComponent implements AfterViewInit {
  @Input() item!: any;
  @ViewChild('nameElement') nameElement?: ElementRef<HTMLParagraphElement>;

  isTruncated = signal(false);

  constructor(
    private localeService: LocaleService
  ) {}

  ngAfterViewInit() {
    this.checkTruncation();
  }

  checkTruncation() {
    if (this.nameElement?.nativeElement) {
      const element = this.nameElement.nativeElement;
      this.isTruncated.set(element.scrollHeight > element.clientHeight);
    }
  }

  formatPrice(price?: UtilsPrice): string {
    return PriceUtils.formatPrice(price, this.localeService.getXLocale());
  }

  protected readonly PriceUtils = PriceUtils;
  protected readonly BrickUtils = BrickUtils;
}
