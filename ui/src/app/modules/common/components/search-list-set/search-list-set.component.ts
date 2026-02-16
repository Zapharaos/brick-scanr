import {AfterViewInit, Component, Input, ViewChild, ElementRef, ChangeDetectorRef} from '@angular/core';
import {Tag} from "primeng/tag";
import {Tooltip} from 'primeng/tooltip';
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
        Tooltip,
        TranslatePipe,
        NgOptimizedImage
    ],
  templateUrl: './search-list-set.component.html',
  styleUrl: './search-list-set.component.scss'
})
export class SearchListSetComponent implements AfterViewInit {

  @Input() item!: any;
  @ViewChild('nameElement') nameElement?: ElementRef<HTMLParagraphElement>;

  name: string = '';
  isTruncated = false;

  constructor(
    private localeService: LocaleService,
    private cdr: ChangeDetectorRef
  ) {}

  ngAfterViewInit() {
    if (this.item.name !== undefined && this.item.name !== null && this.item.name !== '') {
      this.name = this.item.name
    } else {
      this.name = this.item.bricklink_name
    }

    // Wait for the DOM to update with the new name value before checking truncation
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

  protected readonly SetUtils = SetUtils;
}
