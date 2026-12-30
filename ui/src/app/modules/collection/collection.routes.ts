import {Routes} from '@angular/router';
import {CollectionComponent} from '@modules/collection/pages/collection/collection.component';

export const routes: Routes = [
  {
    path: '',
    component: CollectionComponent,
    data: { seo: { titleKey: 'seo.collection.title', descKey: 'seo.collection.desc' } }
  },
];
