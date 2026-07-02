import { Routes, Router } from '@angular/router';
import { inject } from '@angular/core';
import {HomeComponent} from "@modules/common/pages/home/home.component";
import {environment} from '../../../environments/environment';
import {LocaleService} from '@core/services/locale.service';

/** Pages dev-only : accessibles en dev uniquement ; en prod → redirige vers l'accueil. */
const devOnlyGuard = () =>
  environment.production
    ? inject(Router).parseUrl(`/${inject(LocaleService).getUrlPath()}`)
    : true;

export const routes: Routes = [
  {
    path: '',
    component: HomeComponent,
    data: { seo: { titleKey: 'seo.home.title', descKey: 'seo.home.desc', index: true } }
  },
  {
    path: 'og-preview',
    canActivate: [devOnlyGuard],
    loadComponent: () => import('@modules/common/pages/og-preview/og-preview.component').then(m => m.OgPreviewComponent),
    // Gabarit OG dev-only — non indexé (pas de data.seo.index).
  },
];
