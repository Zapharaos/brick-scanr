import {Component, Input, ViewChild, ElementRef, AfterViewInit, ChangeDetectorRef} from '@angular/core';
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
    private localeService: LocaleService,
    private cdr: ChangeDetectorRef
  ) {}

  ngAfterViewInit() {
    // Wait for the DOM to update before checking truncation
    setTimeout(() => {
      this.checkTruncation();
      this.cdr.detectChanges();
    });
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
