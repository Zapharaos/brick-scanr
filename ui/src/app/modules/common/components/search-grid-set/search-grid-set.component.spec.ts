import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SearchGridSetComponent } from './search-grid-set.component';

describe('SearchGridSetComponent', () => {
  let component: SearchGridSetComponent;
  let fixture: ComponentFixture<SearchGridSetComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SearchGridSetComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(SearchGridSetComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
