import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SearchGridBrickComponent } from './search-grid-brick.component';

describe('SearchGridBrickComponent', () => {
  let component: SearchGridBrickComponent;
  let fixture: ComponentFixture<SearchGridBrickComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SearchGridBrickComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(SearchGridBrickComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
