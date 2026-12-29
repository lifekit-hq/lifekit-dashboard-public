import {provideZonelessChangeDetection} from '@angular/core';
import {TestBed} from '@angular/core/testing';

import {pipelineOf, type PipelineView} from './pipeline.model';
import {PipelineSectionComponent} from './pipeline-section.component';
import {type StatusPage} from './status-page.model';
import fixture from './testing/fleet-summary-pipeline.json';

async function render(pipeline: PipelineView | null): Promise<HTMLElement> {
  TestBed.configureTestingModule({providers: [provideZonelessChangeDetection()]});
  const created = TestBed.createComponent(PipelineSectionComponent);
  created.componentRef.setInput('pipeline', pipeline);
  created.componentRef.setInput('unavailable', 'Unavailable: not published.');
  await created.whenStable();
  return created.nativeElement as HTMLElement;
}

const view = (): PipelineView | null => pipelineOf(fixture.status_page as unknown as StatusPage);

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error('expected an element');
  }
  return value;
}

const stage = (root: HTMLElement, name: string): HTMLElement =>
  must(root.querySelector<HTMLElement>(`[data-testid="pipeline-stage"][data-stage="${name}"]`));
// The table row holding a queue's cells, from the marker inside its first cell.
const tableRow = (marker: Element): HTMLElement => must(marker.closest<HTMLElement>('tr'));
const cellsOf = (row: HTMLElement): (string | undefined)[] =>
  Array.from(row.querySelectorAll('td')).map(c => c.textContent?.replace(/\s+/g, ' ').trim());

describe('PipelineSectionComponent', () => {
  it('lists the six stages in order', async () => {
    const root = await render(view());

    const stages = Array.from(root.querySelectorAll('[data-testid="pipeline-stage"]'));
    expect(stages.map(s => s.getAttribute('data-stage'))).toEqual([
      'capture',
      'evaluate',
      'shape',
      'build',
      'deliver',
      'learn',
    ]);
    expect(stages.map(s => s.querySelector('h3')?.textContent?.trim())).toEqual([
      'Capture',
      'Evaluate',
      'Shape',
      'Build',
      'Deliver',
      'Learn',
    ]);
  });

  it('shows a read queue with its count, oldest age, threshold and stalled count', async () => {
    const root = await render(view());

    const marker = must(stage(root, 'evaluate').querySelector('[data-testid="pipeline-row"]'));
    const cells = cellsOf(tableRow(marker));
    expect(cells[0]).toContain('Scout finds');
    expect(cells[0]).toContain('scout');
    expect(cells.slice(1)).toEqual(['12', '16d', '1d', '11']);
    expect(marker.getAttribute('data-flag')).toBe('stalled');
    expect(marker.querySelector('[data-testid="pipeline-reason"]')).toBeNull();
  });

  it('shows an unread queue as dashes with its reason, never 0', async () => {
    const root = await render(view());

    const marker = must(stage(root, 'capture').querySelector('[data-unread]'));
    const row = tableRow(marker);
    expect(cellsOf(row).slice(1)).toEqual(['-', '-', '2d', '-']);
    expect(marker.querySelector('[data-testid="pipeline-reason"]')?.textContent).toContain(
      'unrouted: no unrouted check run recorded'
    );
    expect(row.textContent).not.toMatch(/\b0\b/);
  });

  it('says so for a stage with no queue, under its heading', async () => {
    const root = await render(view());

    const shape = stage(root, 'shape');
    expect(shape.querySelectorAll('[data-testid="pipeline-row"]').length).toBe(0);
    expect(shape.textContent).toContain('No queue published for this stage.');
    expect(shape.querySelector('h3')?.textContent).toContain('Shape');
  });

  it('opens with the stalled and unread counts in the sublabel', async () => {
    const root = await render(view());

    expect(root.textContent).toContain('162 stalled · 2 not read');
  });

  it('has no write controls', async () => {
    const root = await render(view());

    const section = root.querySelector('section[aria-label="Queues"]') as HTMLElement;
    expect(section.querySelectorAll('cmn-button, a, input, form').length).toBe(0);
  });

  it('says unavailable when there is no list', async () => {
    const root = await render(null);

    expect(root.querySelector('[data-testid="unavailable"]')?.textContent).toContain(
      'Unavailable: not published.'
    );
    expect(root.querySelector('[data-testid="pipeline-row"]')).toBeNull();
  });
});
