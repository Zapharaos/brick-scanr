import { Component } from '@angular/core';
import {BasicLayoutComponent} from '@shared/layouts/basic-layout/basic-layout.component';
import {InputText} from 'primeng/inputtext';
import {FormsModule} from '@angular/forms';
import {ButtonDirective, ButtonIcon} from 'primeng/button';
import {TranslatePipe} from "@ngx-translate/core";

export enum ViewMode {
  DEFAULT = 'default',
  QUERY = 'query'
}

@Component({
  selector: 'app-home',
  imports: [
    BasicLayoutComponent,
    InputText,
    FormsModule,
    ButtonDirective,
    ButtonIcon,
    TranslatePipe,
  ],
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss'
})
export class HomeComponent {
  ViewMode = ViewMode; // Expose enum to template
  viewMode: ViewMode = ViewMode.DEFAULT;
  searchTerm: string = '';

  onSearch(): void {
    if (this.searchTerm?.trim()) {
      this.viewMode = ViewMode.QUERY;
      // TODO : Implement search functionality
    }
  }
}
