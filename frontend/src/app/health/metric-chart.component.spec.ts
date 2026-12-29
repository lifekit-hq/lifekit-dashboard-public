import type {ChartSpec} from './health.model';
import {chartConfigOf} from './metric-chart.component';

function spec(over: Partial<ChartSpec> = {}): ChartSpec {
  return {
    id: 'panel',
    title: 'Panel',
    subtitle: '',
    dates: ['2026-05-01', '2026-05-02'],
    series: [{kind: 'line', label: 'value', step: 1, values: [0.3, 0.4]}],
    format: 'count',
    lines: [],
    band: null,
    readout: null,
    ...over,
  };
}

function yScale(s: ChartSpec) {
  return chartConfigOf(s).options?.scales?.['y'] as {max?: number; suggestedMax?: number};
}

describe('chartConfigOf y axis', () => {
  it('reaches a target line above the data, with headroom', () => {
    const {suggestedMax} = yScale(spec({lines: [{value: 0.8, label: 'target 0.8'}]}));
    expect(suggestedMax).toBeGreaterThan(0.8);
  });

  it('reaches the top of a target band', () => {
    const {suggestedMax} = yScale(spec({band: {min: 40, max: 70, label: 'target band'}}));
    expect(suggestedMax).toBeGreaterThan(70);
  });

  it('follows the highest target', () => {
    const {suggestedMax} = yScale(
      spec({
        lines: [{value: 7, label: 'a'}],
        band: {min: 1, max: 9, label: 'b'},
      })
    );
    expect(suggestedMax).toBeGreaterThan(9);
  });

  it('suggests nothing without a target, and keeps an explicit yMax', () => {
    expect(yScale(spec()).suggestedMax).toBeUndefined();
    expect(yScale(spec({yMax: 100})).max).toBe(100);
  });
});

describe('chartConfigOf quota options', () => {
  it('draws a dashed line, without points, joined across gaps', () => {
    const config = chartConfigOf(
      spec({
        series: [
          {
            kind: 'line',
            label: 'Forecast',
            step: 1,
            values: [10, null, 90],
            dashed: true,
            noPoints: true,
            spanGaps: true,
          },
        ],
      })
    );
    const line = config.data.datasets[0] as {
      borderDash: number[];
      pointRadius: number;
      spanGaps: boolean;
    };
    expect(line.borderDash.length).toBeGreaterThan(0);
    expect(line.pointRadius).toBe(0);
    expect(line.spanGaps).toBe(true);
  });

  it('takes the axis labels and tooltip titles from the spec and keeps every tick', () => {
    const config = chartConfigOf(
      spec({labels: ['Mon 12', ''], titles: ['Mon 06:00', 'Mon 07:00']})
    );
    expect(config.data.labels).toEqual(['Mon 12', '']);
    const x = config.options?.scales?.['x'] as {ticks: {autoSkip?: boolean}};
    expect(x.ticks.autoSkip).toBe(false);
    const title = config.options?.plugins?.tooltip?.callbacks?.title as (
      items: unknown[]
    ) => string;
    expect(title([{dataIndex: 1}])).toBe('Mon 07:00');
  });

  it('adds a marker plugin and hides the legend in the compact size', () => {
    const many = spec({
      series: [1, 2, 3].map(n => ({
        kind: 'line' as const,
        label: `s${n}`,
        step: n,
        values: [n, n],
      })),
      markers: [{index: 1, label: 'Resets Mon 06:00'}],
    });
    expect(chartConfigOf(many).options?.plugins?.legend?.display).toBe(true);
    expect(chartConfigOf(many, true).options?.plugins?.legend?.display).toBe(false);
    expect(chartConfigOf(many).plugins?.map(p => p.id)).toContain('lkdMarkers');
  });
});
