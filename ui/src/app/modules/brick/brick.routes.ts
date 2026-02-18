import { Routes } from '@angular/router';
import {BrickComponent} from '@modules/brick/pages/brick/brick.component';
import {NotFoundComponent} from '@modules/common/pages/not-found/not-found.component';

export const routes: Routes = [
  {
    path: 'design/:number',
    component: BrickComponent,
    data: { type: 'design' }
  },
  {
    path: 'element/:number',
    component: BrickComponent,
    data: { type: 'element' }
  },
  {
    path: ':number',
    component: BrickComponent,
    data: { type: 'element' } // Default to element for backward compatibility
  },
  {
    path: '**',
    component: NotFoundComponent
  }
];
