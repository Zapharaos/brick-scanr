import {TestBed} from '@angular/core/testing';
import {provideTranslateService} from '@ngx-translate/core';
import {of, throwError} from 'rxjs';
import {MarketplaceService} from '@core/api';
import {MarketplacePricesComponent} from './marketplace-prices.component';

describe('MarketplacePricesComponent', () => {
  const render = (response: any) => {
    const api = {fetchMarketplacePrices: jasmine.createSpy().and.returnValue(response)};
    TestBed.configureTestingModule({providers: [provideTranslateService(), {provide: MarketplaceService, useValue: api}]});
    const fixture = TestBed.createComponent(MarketplacePricesComponent);
    fixture.componentRef.setInput('type', 'part');
    fixture.componentRef.setInput('id', '300121');
    fixture.detectChanges();
    fixture.detectChanges();
    return {api, element: fixture.nativeElement as HTMLElement, fixture};
  };
  const cells = (element: Element) => [...element.querySelectorAll('td')].map(cell => cell.textContent);

  it('shows the lowest prices with their credit, the others on demand, and never an unknown price as 0', () => {
    const {api, element, fixture} = render(of({available: true, currency: 'USD', approximate: true, prices: [
      {type: 'part', id: '300121', min_new: 0.0042, avg_new: 1.5, lots_new: 3, lots_used: 0, date: '2026-01-02', url: 'https://www.brickowl.com/boid/1-2'},
    ]}));
    expect(api.fetchMarketplacePrices).toHaveBeenCalledOnceWith({items: [{type: 'part', id: '300121'}]});
    expect([...element.querySelectorAll('dd')].map(price => price.textContent!.trim())).toEqual(['marketplace.from', 'brick.status.unknown']);
    expect(element.querySelector('a')!.href).toBe('https://www.brickowl.com/boid/1-2');

    element.querySelector<HTMLElement>('app-info button')!.click();
    fixture.detectChanges();
    const details = document.querySelector('.p-popover')!;
    expect(cells(details)).toEqual(['$0.0042', '$1.50', '3', 'brick.status.unknown', 'brick.status.unknown', '0']);
    expect(details.textContent).toContain('1/2/2026');
    expect(details.textContent).toContain('marketplace.approximate');
  });

  it('shows nothing when the server has no marketplace prices', () => {
    expect(render(of({available: false, approximate: false, prices: []})).element.textContent!.trim()).toBe('');
  });

  it('says when the prices could not be loaded', () => {
    expect(render(throwError(() => new Error())).element.textContent).toContain('marketplace.unavailable');
  });
});
