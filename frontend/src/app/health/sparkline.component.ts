import {ChangeDetectionStrategy, Component, computed, input} from '@angular/core';

const WIDTH = 96;
const HEIGHT = 28;
const PAD = 2;
const MIN_POINTS = 2;
const BOTH_SIDES = 2;

// A small trend line beside a number: the measured points joined in order, a gap where a day was
// not measured, scaled to its own range. No axis and no numbers; the tile carries those.
@Component({
  selector: 'lkd-sparkline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (segments().length) {
      <svg
        [attr.viewBox]="'0 0 ' + width + ' ' + height"
        [attr.width]="width"
        [attr.height]="height"
        class="shrink-0 text-accent-default"
        role="img"
        aria-label="Trend over the charted days"
        data-testid="trend"
      >
        @for (segment of segments(); track $index) {
          <polyline
            [attr.points]="segment"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        }
      </svg>
    }
  `,
})
export class SparklineComponent {
  public readonly values = input.required<readonly (number | null)[]>();

  protected readonly width = WIDTH;
  protected readonly height = HEIGHT;

  /** One polyline per run of measured days; nothing when fewer than two days are measured. */
  protected readonly segments = computed((): string[] => {
    const values = this.values();
    const present = values.filter((v): v is number => v !== null);
    if (present.length < MIN_POINTS) {
      return [];
    }
    const lo = Math.min(...present);
    const span = Math.max(...present) - lo || 1;
    const step = (WIDTH - BOTH_SIDES * PAD) / Math.max(values.length - 1, 1);
    const runs: string[][] = [[]];
    values.forEach((v, i) => {
      if (v === null) {
        runs.push([]);
        return;
      }
      const x = PAD + i * step;
      const y = HEIGHT - PAD - ((v - lo) / span) * (HEIGHT - BOTH_SIDES * PAD);
      runs[runs.length - 1].push(`${x.toFixed(1)},${y.toFixed(1)}`);
    });
    // A run of one point draws as a dot-length line so a lone measured day still shows.
    return runs
      .filter(run => run.length)
      .map(run => (run.length === 1 ? `${run[0]} ${run[0]}` : run.join(' ')));
  });
}
