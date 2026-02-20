import {Component, Input, ViewChild, ElementRef, AfterViewInit} from '@angular/core';
import {LocaleService} from '@core/services/locale.service';
import {UtilsPrice} from '@core/api';
import {PriceUtils} from '@shared/utils/price';
import {Tag} from 'primeng/tag';
import {Tooltip} from 'primeng/tooltip';
import {TranslatePipe} from '@ngx-translate/core';
import {BrickUtils} from '@shared/utils/brick';
import {NgOptimizedImage} from '@angular/common';

@Component({
  selector: 'app-search-list-brick',
  imports: [
    Tag,
    Tooltip,
    TranslatePipe,
    NgOptimizedImage
  ],
  templateUrl: './search-list-brick.component.html',
  styleUrl: './search-list-brick.component.scss'
})
export class SearchListBrickComponent implements AfterViewInit {
  @Input() item!: any;
  @ViewChild('nameElement') nameElement?: ElementRef<HTMLParagraphElement>;

  isTruncated = false;

  constructor(
    private localeService: LocaleService
  ) {}

  ngAfterViewInit() {
    this.checkTruncation();
    console.log(this.item.id.element_id, "-", this.item.id.design_id, this.item.ids.length)
  }

  checkTruncation() {
    if (this.nameElement?.nativeElement) {
      const element = this.nameElement.nativeElement;
      this.isTruncated = element.scrollHeight > element.clientHeight;
    }
  }

  formatPrice(price?: UtilsPrice): string {
    return PriceUtils.formatPrice(price, this.localeService.getXLocale());
  }

  protected readonly BrickUtils = BrickUtils;
}
