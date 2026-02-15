import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SearchListSetComponent } from './search-list-set.component';

describe('SearchListSetComponent', () => {
  let component: SearchListSetComponent;
  let fixture: ComponentFixture<SearchListSetComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SearchListSetComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(SearchListSetComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
