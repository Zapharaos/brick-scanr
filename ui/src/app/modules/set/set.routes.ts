import { Routes } from '@angular/router';
import {SetComponent} from '@modules/set/pages/set/set.component';
import {NotFoundComponent} from '@modules/common/pages/not-found/not-found.component';

export const routes: Routes = [
  {
    path: ':slug',
    component: SetComponent
  },
  {
    path: '**',
    component: NotFoundComponent
  }
];
