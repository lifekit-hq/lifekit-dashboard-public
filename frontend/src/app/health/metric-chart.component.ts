import {DOCUMENT} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  type OnDestroy,
  signal,
  viewChild,
} from '@angular/core';
import {
  CHART_FONT_SIZE,
  chartFontFamily,
  NEUTRAL_STEP,
  resolveLineChartTokens,
  seriesColor,
} from '@lifekit-hq/charts-core';
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  type ChartConfiguration,
  type ChartDataset,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  type Plugin,
  PointElement,
  type Scale,
  Tooltip,
} from 'chart.js';

import {
  type ChartSeries,
  type ChartSpec,
  formatValue,
  lastWhere,
  ROLLING_LABEL,
  shortDate,
  type ValueFormat,
} from './health.model';

Chart.register(
  CategoryScale,
  LinearScale,
  LineController,
  BarController,
  PointElement,
  LineElement,
  BarElement,
  Tooltip,
  Legend
);

const BAND_ALPHA = 0.14;
const DOT_ALPHA = 0.45;
const BAR_ALPHA = 0.85;
const DASH_ON = 6;
const DASH_OFF = 4;
const DASH = [DASH_ON, DASH_OFF];
const LINE_WIDTH = 3;
const THIN_LINE_WIDTH = 2;
const DOT_RING_ALPHA = 0.7;
const LABEL_INSET = 4;
const LABEL_RISE = 2;
const HEX_COLOR_LENGTH = 7; // "#rrggbb"
const HEX_RADIX = 16;
const BYTE = 255;
const BYTE_BITS = 8;
const POINT_RADIUS = 3;
const DOT_RADIUS = 4;
const Y_AXIS = 'y';
/** Charts with more series than this (or any bars) show a legend. */
const MAX_UNLABELLED_SERIES = 2;
const MAX_TICKS = 6;
const MAX_X_TICKS = 8;
const MAX_BAR_WIDTH = 18;
const LINE_TENSION = 0.25;
/** A chart narrower than this (px) labels its days with the weekday only. */
const NARROW_PLOT = 520;

// Canvas cannot take a CSS colour with an alpha channel from a token, so the alpha is applied as
// globalAlpha where it matters (the band) and as a derived rgba() elsewhere.
function withAlpha(color: string, alpha: number): string {
  const probe = document.createElement('canvas').getContext('2d');
  if (!probe) {
    return color;
  }
  probe.fillStyle = color;
  const resolved = probe.fillStyle; // "#rrggbb" or "rgba(...)"
  if (resolved.startsWith('#') && resolved.length === HEX_COLOR_LENGTH) {
    const n = Number.parseInt(resolved.slice(1), HEX_RADIX);

    return `rgba(${(n >> (BYTE_BITS + BYTE_BITS)) & BYTE}, ${(n >> BYTE_BITS) & BYTE}, ${n & BYTE}, ${alpha})`;
  }
  return resolved;
}

function colorOf(step: ChartSeries['step']): string {
  return seriesColor(step === 'neutral' ? NEUTRAL_STEP : step);
}

// Target lines and the target band are drawn under the data, from the axis they belong to.
function targetsPlugin(spec: ChartSpec, textColor: string, bandColor: string): Plugin {
  return {
    id: 'lkdTargets',
    beforeDatasetsDraw(chart) {
      const {ctx, chartArea, scales} = chart;
      const y = scales[Y_AXIS];
      if (!y) {
        return;
      }
      ctx.save();
      if (spec.band) {
        const top = y.getPixelForValue(spec.band.max);
        const bottom = y.getPixelForValue(spec.band.min);
        ctx.globalAlpha = BAND_ALPHA;
        ctx.fillStyle = bandColor;
        ctx.fillRect(chartArea.left, top, chartArea.right - chartArea.left, bottom - top);
        ctx.globalAlpha = 1;
        ctx.fillStyle = textColor;
        ctx.font = `${CHART_FONT_SIZE}px ${chartFontFamily()}`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.fillText(spec.band.label, chartArea.right - LABEL_INSET, top - LABEL_RISE);
      }
      for (const line of spec.lines) {
        const at = y.getPixelForValue(line.value);
        ctx.strokeStyle = textColor;
        ctx.lineWidth = 1.5;
        ctx.setLineDash(DASH);
        ctx.beginPath();
        ctx.moveTo(chartArea.left, at);
        ctx.lineTo(chartArea.right, at);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = textColor;
        ctx.font = `${CHART_FONT_SIZE}px ${chartFontFamily()}`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.fillText(line.label, chartArea.right - LABEL_INSET, at - LABEL_RISE);
      }
      ctx.restore();
    },
  };
}

// Vertical markers (a window's reset) are drawn over the data at their point, with the label
// against the plot's bottom edge on the side that stays inside it (the burn-down's corner that is
// always empty).
function markersPlugin(spec: ChartSpec, textColor: string): Plugin {
  return {
    id: 'lkdMarkers',
    afterDatasetsDraw(chart) {
      const {ctx, chartArea, scales} = chart;
      const x = scales['x'];
      if (!x || !spec.markers?.length) {
        return;
      }
      ctx.save();
      for (const marker of spec.markers) {
        const at = x.getPixelForValue(marker.index);
        ctx.strokeStyle = textColor;
        ctx.lineWidth = 1.5;
        ctx.setLineDash(DASH);
        ctx.beginPath();
        ctx.moveTo(at, chartArea.top);
        ctx.lineTo(at, chartArea.bottom);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = textColor;
        ctx.font = `${CHART_FONT_SIZE}px ${chartFontFamily()}`;
        const inside = at - chartArea.left > chartArea.right - at;
        ctx.textAlign = inside ? 'right' : 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(
          marker.label,
          at + (inside ? -LABEL_INSET : LABEL_INSET),
          chartArea.bottom - LABEL_RISE
        );
      }
      ctx.restore();
    },
  };
}

function datasetOf(s: ChartSeries): ChartDataset<'line' | 'bar'> {
  const color = colorOf(s.step);
  const yAxisID = s.axis === 'right' ? 'y1' : 'y';
  const partial = s.partial ?? [];
  if (s.kind === 'bars') {
    const bars: ChartDataset<'bar'> = {
      type: 'bar',
      label: s.label,
      data: s.values,
      stack: s.stack,
      yAxisID,
      backgroundColor: s.values.map((_, i) =>
        partial[i] ? withAlpha(color, DOT_ALPHA) : withAlpha(color, BAR_ALPHA)
      ),
      borderColor: color,
      borderWidth: s.values.map((_, i) => (partial[i] ? 1 : 0)),
      maxBarThickness: MAX_BAR_WIDTH,
    };
    return bars;
  }
  if (s.kind === 'dots') {
    const dots: ChartDataset<'line'> = {
      type: 'line',
      label: s.label,
      data: s.values,
      yAxisID,
      showLine: false,
      pointRadius: DOT_RADIUS,
      pointHoverRadius: DOT_RADIUS + THIN_LINE_WIDTH,
      pointBorderWidth: THIN_LINE_WIDTH,
      pointBorderColor: withAlpha(color, DOT_RING_ALPHA),
      // An unfinished day is a hollow dot: its counts are a floor.
      pointBackgroundColor: s.values.map((_, i) =>
        partial[i] ? 'transparent' : withAlpha(color, DOT_ALPHA)
      ),
    };
    return dots;
  }
  const isRolling = s.label === ROLLING_LABEL;
  const stroke = s.faint ? withAlpha(color, DOT_ALPHA) : color;
  const line: ChartDataset<'line'> = {
    type: 'line',
    label: s.label,
    data: s.values,
    yAxisID,
    borderColor: stroke,
    backgroundColor: stroke,
    borderWidth: isRolling && !s.thin ? LINE_WIDTH : THIN_LINE_WIDTH,
    borderDash: s.dashed ? DASH : [],
    pointRadius: isRolling || s.noPoints ? 0 : POINT_RADIUS,
    pointHoverRadius: DOT_RADIUS + 1,
    // A day in progress is drawn hollow on the line too.
    pointBackgroundColor: s.values.map((_, i) => (partial[i] ? 'transparent' : stroke)),
    pointBorderColor: stroke,
    tension: s.spanGaps ? 0 : LINE_TENSION,
    spanGaps: s.spanGaps ?? false,
  };
  return line;
}

// The target plugin draws outside chart.js autoscale, so the y axis is told to reach the highest
// target (plus headroom for its label), or a target above the data would fall off the plot.
const TARGET_HEADROOM = 1.15;

function targetCeiling(spec: ChartSpec): number | undefined {
  const targets = [...spec.lines.map(l => l.value), ...(spec.band ? [spec.band.max] : [])];
  return targets.length ? Math.max(...targets) * TARGET_HEADROOM : undefined;
}

export function chartConfigOf(
  spec: ChartSpec,
  compact = false
): ChartConfiguration<'line' | 'bar'> {
  const tokens = resolveLineChartTokens();
  const hasRight = spec.series.some(s => s.axis === 'right');
  const font = {family: chartFontFamily(), size: CHART_FONT_SIZE};
  const fmt = (format: ValueFormat) => (v: number | string) => formatValue(format, Number(v));
  const bandColor = colorOf(1);
  return {
    type: 'bar',
    data: {
      labels: spec.labels ?? spec.dates.map(shortDate),
      datasets: spec.series.map(s => datasetOf(s)),
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: {mode: 'index', intersect: false},
      scales: {
        x: {
          stacked: spec.series.some(s => s.stack),
          grid: {display: false},
          ticks: spec.labels
            ? {
                color: tokens.textSecondary,
                font,
                autoSkip: false,
                maxRotation: 0,
                // A narrow plot (the compact size, a phone) has room for the weekday only ("Mon",
                // not "Mon 12").
                callback(this: Scale, _value, index) {
                  const label = spec.labels?.[index] ?? '';
                  return compact || this.chart.width < NARROW_PLOT ? label.split(' ')[0] : label;
                },
              }
            : {color: tokens.textSecondary, font, maxTicksLimit: MAX_X_TICKS, maxRotation: 0},
        },
        y: {
          beginAtZero: true,
          max: spec.yMax,
          suggestedMax: targetCeiling(spec),
          stacked: spec.series.some(s => s.stack),
          grid: {color: tokens.borderDefault},
          ticks: {
            color: tokens.textSecondary,
            font,
            callback: fmt(spec.format),
            maxTicksLimit: MAX_TICKS,
          },
        },
        ...(hasRight
          ? {
              y1: {
                position: 'right' as const,
                beginAtZero: true,
                grid: {display: false},
                ticks: {
                  color: tokens.textSecondary,
                  font,
                  callback: fmt(spec.rightFormat ?? 'count'),
                  maxTicksLimit: MAX_TICKS,
                },
              },
            }
          : {}),
      },
      plugins: {
        legend: {
          display:
            !compact &&
            (spec.series.length > MAX_UNLABELLED_SERIES ||
              spec.series.some(s => s.kind === 'bars')),
          position: 'bottom',
          labels: {color: tokens.textSecondary, font, boxWidth: 12, boxHeight: 12},
        },
        tooltip: {
          callbacks: {
            title: items => {
              const titled = spec.titles?.[items[0]?.dataIndex ?? 0];
              if (titled !== undefined) {
                return titled;
              }
              const date = spec.dates[items[0]?.dataIndex ?? 0] ?? '';
              const partial = spec.series.some(s => s.partial?.[items[0]?.dataIndex ?? 0]);
              return partial ? `${shortDate(date)} (in progress)` : shortDate(date);
            },
            label: item => {
              const s = spec.series[item.datasetIndex];
              if (!s || item.parsed.y === null) {
                return '';
              }
              const note = s.notes?.[item.dataIndex];
              const text = formatValue(
                s.format ?? (s.axis === 'right' ? (spec.rightFormat ?? spec.format) : spec.format),
                item.parsed.y
              );
              return `${s.label}: ${text}${note ? ` (${note})` : ''}`;
            },
          },
        },
      },
    },
    plugins: [
      targetsPlugin(spec, tokens.textSecondary, bandColor),
      markersPlugin(spec, tokens.textSecondary),
    ],
  };
}

// One of the fleet health panels. The packaged chart elements draw a single series with no target
// lines, so this draws on chart.js directly with the same token palette and font: daily dots, a
// bold rolling line, dashed target lines or a band, and hollow marks for a day still in progress.
/** What the canvas colours depend on: the theme, the preset and the seed's colour properties. */
function lookKey(root: HTMLElement): string {
  const colours = Array.from(root.style)
    .filter(name => name.startsWith('--color-'))
    .map(name => `${name}:${root.style.getPropertyValue(name)}`);
  return [root.dataset['theme'], root.dataset['preset'], ...colours].join('|');
}

@Component({
  selector: 'lkd-metric-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      [attr.aria-label]="summary()"
      [class]="compact() ? 'relative h-36 w-full' : 'relative h-56 w-full'"
      role="img"
    >
      <canvas #chartCanvas></canvas>
    </div>
  `,
})
export class MetricChartComponent implements OnDestroy {
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('chartCanvas');
  private chart: Chart | null = null;

  // Canvas colours are resolved when a chart is built, so a change of the look rebuilds it: the
  // light or dark theme (`data-theme`), the design preset (`data-preset`) and the seed colour (the
  // inline `--color-*` properties) all land on <html>, which the library's own chart elements watch
  // too. Other inline properties there (the layout's insets) leave the key, and the chart, as is.
  private readonly root = inject(DOCUMENT).documentElement;
  private readonly themeKey = signal(lookKey(this.root));

  public readonly spec = input.required<ChartSpec>();
  /** The small size of the landing rail: shorter, no legend. */
  public readonly compact = input(false);

  protected readonly summary = computed(() => {
    const spec = this.spec();
    const last = (s: ChartSeries): string => {
      const v = lastWhere(s.values, x => x !== null);
      return v === undefined || v === null ? 'no data' : formatValue(s.format ?? spec.format, v);
    };
    return `${spec.title}: ${spec.series.map(s => `${s.label} ${last(s)}`).join(', ')}`;
  });

  constructor() {
    const looks = new MutationObserver(() => this.themeKey.set(lookKey(this.root)));
    looks.observe(this.root, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-preset', 'style'],
    });
    inject(DestroyRef).onDestroy(() => looks.disconnect());

    effect(() => {
      const spec = this.spec();
      const compact = this.compact();
      this.themeKey();
      const ctx = this.canvas().nativeElement.getContext('2d');
      if (!ctx) {
        return; // no canvas (a test DOM): the aria-label still carries the numbers
      }
      this.chart?.destroy();
      this.chart = new Chart(ctx, chartConfigOf(spec, compact));
    });
  }

  public ngOnDestroy(): void {
    this.chart?.destroy();
    this.chart = null;
  }
}
