import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    loadChildren: () => import('./modules/common/common.routes').then(m => m.routes),
  },
  {
    path: 'set',
    loadChildren: () => import('./modules/set/set.routes').then(m => m.routes),
  },
  {
    path: '',
    loadChildren: () => import('./modules/docs/docs.routes').then(m => m.routes),
  },
];
