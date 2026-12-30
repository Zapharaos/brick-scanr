import { Routes } from '@angular/router';
import { localeGuard } from '@core/guards/locale.guard';
import { detectBrowserLocale } from '@core/config/locale.config';

export const routes: Routes = [
  {
    path: ':locale',
    canActivate: [localeGuard],
    children: [
      {
        path: '',
        loadChildren: () => import('./modules/common/common.routes').then(m => m.routes),
      },
      {
        path: 'set',
        loadChildren: () => import('./modules/set/set.routes').then(m => m.routes),
      },
      {
        path: 'brick',
        loadChildren: () => import('./modules/brick/brick.routes').then(m => m.routes),
      },
      {
        path: 'collection',
        loadChildren: () => import('./modules/collection/collection.routes').then(m => m.routes),
      },
      {
        path: '',
        loadChildren: () => import('./modules/docs/docs.routes').then(m => m.routes),
      },
      {
        path: '**',
        loadComponent: () => import('./modules/common/pages/not-found/not-found.component').then(m => m.NotFoundComponent)
      }
    ]
  },
  {
    path: '',
    redirectTo: () => detectBrowserLocale(),
    pathMatch: 'full'
  },
  {
    path: '**',
    loadComponent: () => import('./modules/common/pages/not-found/not-found.component').then(m => m.NotFoundComponent)
  }
];
