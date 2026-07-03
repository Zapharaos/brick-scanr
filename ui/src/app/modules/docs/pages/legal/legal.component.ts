import { Component } from '@angular/core';
import { BasicLayoutComponent } from '@shared/layouts/basic-layout/basic-layout.component';
import { TranslatePipe } from '@ngx-translate/core';
import { ScrollToTopComponent } from '@shared/components/scroll-to-top/scroll-to-top.component';

@Component({
  selector: 'app-legal',
  imports: [
    BasicLayoutComponent,
    TranslatePipe,
    ScrollToTopComponent
  ],
  templateUrl: './legal.component.html',
  styleUrl: './legal.component.scss'
})
export class LegalComponent {
  protected readonly contactEmail = 'contact@matthieu-freitag.com';
}
