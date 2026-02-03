import { Routes } from '@angular/router';
import {HomeComponent} from '@modules/home/home.component';
import {SetComponent} from '@modules/set/set.component';

export const routes: Routes = [
  {
    path: '',
    component: HomeComponent,
  },
  {
    path: 'set/:slug',
    component: SetComponent
  }
];
