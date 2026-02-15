import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SearchListBrickComponent } from './search-list-brick.component';

describe('SearchListBrickComponent', () => {
  let component: SearchListBrickComponent;
  let fixture: ComponentFixture<SearchListBrickComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SearchListBrickComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(SearchListBrickComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
