import {provideZonelessChangeDetection} from '@angular/core';
import {TestBed} from '@angular/core/testing';

import {SparklineComponent} from './sparkline.component';

function draw(values: (number | null)[]): HTMLElement {
  TestBed.configureTestingModule({providers: [provideZonelessChangeDetection()]});
  const view = TestBed.createComponent(SparklineComponent);
  view.componentRef.setInput('values', values);
  view.detectChanges();
  return view.nativeElement as HTMLElement;
}

describe('SparklineComponent', () => {
  it('joins the measured days into one line', () => {
    const root = draw([1, 2, 3, 4]);

    expect(root.querySelectorAll('polyline')).toHaveLength(1);
    expect(root.querySelector('svg')?.getAttribute('role')).toBe('img');
  });

  it('breaks the line where a day was not measured', () => {
    expect(draw([1, 2, null, 3, 4]).querySelectorAll('polyline')).toHaveLength(2);
  });

  it('draws nothing when only one day was measured', () => {
    expect(draw([null, 5, null]).querySelector('svg')).toBeNull();
  });

  it('draws nothing for no days', () => {
    expect(draw([]).querySelector('svg')).toBeNull();
  });
});
