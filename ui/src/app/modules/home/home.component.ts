import {AfterViewInit, Component, ViewChild} from '@angular/core';
import {BasicLayoutComponent} from '@shared/layouts/basic-layout/basic-layout.component';
import {FormsModule} from '@angular/forms';
import {take} from 'rxjs';
import {ActivatedRoute} from '@angular/router';
import {TableModule} from 'primeng/table';
import {SearchComponent} from '@shared/components/search/search.component';

@Component({
  selector: 'app-home',
  imports: [
    BasicLayoutComponent,
    FormsModule,
    TableModule,
    SearchComponent,
  ],
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss'
})
export class HomeComponent implements AfterViewInit {
  @ViewChild(SearchComponent) searchComponent!: SearchComponent;

  constructor(
    private route: ActivatedRoute,
  ) {}

  isDisplayMaximal(): boolean {
    return this.searchComponent?.isDisplayMaximal() ?? false;
  }

  isDisplayMinimal(): boolean {
    return this.searchComponent?.isDisplayMinimal() ?? false;
  }

  ngAfterViewInit(): void {
    // Read initial query param once and trigger search if present
    this.route.queryParams.pipe(take(1)).subscribe(params => {
      const q = params['q'];
      if (q) {
        // Trigger search automatically when page loads with a query
        this.searchComponent.onSearch(q);
      }
    });
  }
}
