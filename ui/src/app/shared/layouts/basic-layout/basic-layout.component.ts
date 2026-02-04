import {Component, Input, TemplateRef} from '@angular/core';
import {Router, RouterOutlet} from "@angular/router";
import {ButtonModule} from "primeng/button";
import {TranslateModule} from "@ngx-translate/core";
import {FormsModule} from "@angular/forms";
import {SettingsDialogComponent} from '@shared/components/settings-dialog/settings-dialog.component';
import {NgOptimizedImage, NgStyle} from '@angular/common';
import {FooterComponent} from '@shared/components/footer/footer.component';

@Component({
    selector: 'app-basic-layout',
    standalone: true,
  imports: [
    ButtonModule,
    TranslateModule,
    FormsModule,
    SettingsDialogComponent,
    NgOptimizedImage,
    NgStyle,
    FooterComponent,
    RouterOutlet,
  ],
    templateUrl: './basic-layout.component.html',
    styleUrl: './basic-layout.component.scss'
})
export class BasicLayoutComponent {

  protected readonly logoPath = "assets/img/logo.svg";
  @Input() actionsTemplate!: TemplateRef<unknown>;
  settingsDialogVisible: boolean = false;

  constructor(
    private router: Router,
  ) {
  }

  home() {
    this.router.navigate(['/']);
  }

  openSettingsDialog() {
    this.settingsDialogVisible = true;
  }
}
