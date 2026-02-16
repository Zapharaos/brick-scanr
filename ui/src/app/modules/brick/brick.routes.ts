import { Routes } from '@angular/router';
import {BrickComponent} from '@modules/brick/pages/brick/brick.component';
import {NotFoundComponent} from '@modules/common/pages/not-found/not-found.component';

export const routes: Routes = [
  {
    path: ':number',
    component: BrickComponent
  },
  {
    path: '**',
    component: NotFoundComponent
  }
];
