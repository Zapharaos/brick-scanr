import {AfterViewInit, Component, Input, ViewChild, ElementRef, OnInit, signal} from '@angular/core';
import {Tag} from "primeng/tag";
import {Tooltip} from 'primeng/tooltip';
import {TranslatePipe} from "@ngx-translate/core";
import {SetUtils} from "@shared/utils/set";
import {UtilsPrice, UtilsStatus} from '@core/api';
import {PriceUtils} from '@shared/utils/price';
import {LocaleService} from '@core/services/locale.service';
import {ItemImageComponent} from '@shared/components/item-image/item-image.component';

@Component({
  selector: 'app-search-list-set',
    imports: [
        Tag,
        Tooltip,
        TranslatePipe,
        ItemImageComponent
    ],
  templateUrl: './search-list-set.component.html',
  styleUrl: './search-list-set.component.scss'
})
export class SearchListSetComponent implements OnInit, AfterViewInit {

  @Input() item!: any;
  @ViewChild('nameElement') nameElement?: ElementRef<HTMLParagraphElement>;

  name: string = '';
  isTruncated = signal(false);

  constructor(
    private localeService: LocaleService
  ) {}

  ngOnInit() {
    if (this.item.name !== undefined && this.item.name !== null && this.item.name !== '') {
      this.name = this.item.name;
    } else {
      this.name = this.item.bricklink_name;
    }
  }

  ngAfterViewInit() {
    // Only check truncation after view is initialized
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
  protected readonly SetUtils = SetUtils;
  protected readonly UtilsStatus = UtilsStatus;
}
