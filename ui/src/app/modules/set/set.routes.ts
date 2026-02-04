import { Routes } from '@angular/router';
import {SetComponent} from '@modules/set/pages/set/set.component';

export const routes: Routes = [
  {
    path: ':slug',
    component: SetComponent
  },
];
