import {TestBed} from '@angular/core/testing';
import {ChartHoverComponent} from './chart-hover.component';

describe('ChartHoverComponent', () => {
  it('shows the closest point while the mouse is over the chart', () => {
    const fixture = TestBed.createComponent(ChartHoverComponent);
    fixture.componentRef.setInput('points', [{x: 0, y: [10]}, {x: 50, y: [20, undefined]}, {x: 100, y: [30]}]);
    fixture.componentRef.setInput('describe', (index: number) => ({title: `day ${index}`, rows: [['Value', `${index} €`]]}));
    fixture.detectChanges();
    const chart = fixture.nativeElement as HTMLElement;
    const {left, width} = chart.getBoundingClientRect();
    const at = (type: string, share: number) => {
      chart.dispatchEvent(new PointerEvent(type, {clientX: left + width * share, pointerType: 'mouse'}));
      fixture.detectChanges();
      return chart.textContent!.trim();
    };

    expect(at('pointermove', 0.1)).toContain('day 0');
    expect(at('pointermove', 0.6)).toContain('day 1');
    expect(chart.querySelectorAll('.rounded-full').length).toBe(1);
    expect(at('pointerleave', 0.6)).toBe('');
  });
});
