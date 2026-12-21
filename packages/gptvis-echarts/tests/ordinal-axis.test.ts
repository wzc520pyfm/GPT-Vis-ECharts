import * as echarts from 'echarts';
import { describe, expect, it } from 'vitest';
import { buildView } from '../src/build';

const GRADES = ['D-', 'D', 'D+', 'C-', 'C', 'C+', 'B-', 'B', 'B+', 'A-', 'A', 'A+', 'S-', 'S', 'S+'];

const annual = {
  type: 'line',
  title: '年度绩效',
  axisYTitle: '等级',
  axisYCategories: GRADES,
  data: [
    { time: '2019年末', value: 'B' },
    { time: '2020年末', value: 'S' },
    { time: '2021年末', value: 'B' },
    { time: '2022年末', value: 'A-' },
  ],
};

function chartOf(input: unknown) {
  const view = buildView(input);
  expect(view.kind).toBe('echarts');
  if (view.kind !== 'echarts') throw new Error(view.message);
  return view;
}

function render(option: Record<string, unknown>, width = 720, height = 480) {
  const chart = echarts.init(null, undefined, { renderer: 'svg', ssr: true, width, height });
  chart.setOption(option, { notMerge: true });
  return chart;
}

describe('ordinal value axis', () => {
  it('keeps string grades off a numeric line until axisYCategories is declared', () => {
    const view = buildView({
      type: 'line',
      data: [
        { time: '2019年末', value: 'B' },
        { time: '2020年末', value: 'S' },
      ],
    });
    expect(view.kind).toBe('pending');
  });

  it('draws annual grades on a category axis from low to high', () => {
    const view = chartOf(annual);
    const yAxis = view.option.yAxis as { type: string; data: string[]; axisLabel: { interval: number; hideOverlap: boolean } };
    const xAxis = view.option.xAxis as { type: string; data: string[]; axisLabel: { hideOverlap: boolean } };
    const series = view.option.series as { data: unknown[]; label?: { show?: boolean } }[];
    expect(yAxis.type).toBe('category');
    expect(yAxis.data).toEqual(GRADES);
    expect(yAxis.axisLabel.interval).toBe(0);
    expect(yAxis.axisLabel.hideOverlap).toBe(false);
    expect(xAxis.type).toBe('category');
    expect(xAxis.data).toEqual(['2019年末', '2020年末', '2021年末', '2022年末']);
    expect(xAxis.axisLabel.hideOverlap).toBe(true);
    expect(series[0].data).toEqual(['B', 'S', 'B', 'A-']);
    expect(series[0].label?.show).not.toBe(true);
    expect(view.option.dataZoom).toBeUndefined();
    expect(view.warnings ?? []).toEqual([]);

    const tooltip = view.option.tooltip as { formatter: (params: unknown) => string };
    const tip = tooltip.formatter([
      { axisValue: '2020年末', seriesName: '数值', data: 'S', value: 'S', marker: '' },
    ]);
    expect(tip).toContain('2020年末');
    expect(tip).toContain('S');
    expect(tip).not.toContain('13');

    const chart = render(view.option);
    try {
      const svg = chart.renderToSVGString();
      for (const grade of GRADES) expect(svg).toContain(`>${grade}<`);
      const low = chart.convertToPixel({ xAxisIndex: 0, yAxisIndex: 0 }, ['2019年末', 'B']) as number[];
      const high = chart.convertToPixel({ xAxisIndex: 0, yAxisIndex: 0 }, ['2020年末', 'S']) as number[];
      expect(high[1]).toBeLessThan(low[1]);
    } finally {
      chart.dispose();
    }
  });

  it('places every mid-year point on 符合预期 and shows only the three declared ticks', () => {
    const view = chartOf({
      type: 'line',
      title: '年中反馈',
      axisYCategories: ['未达预期', '符合预期', '超越预期'],
      data: [
        { time: '2020年中', value: '符合预期' },
        { time: '2021年中', value: '符合预期' },
        { time: '2022年中', value: '符合预期' },
        { time: '2023年中', value: '符合预期' },
      ],
    });
    const yAxis = view.option.yAxis as { type: string; data: string[] };
    const series = view.option.series as { data: string[] }[];
    expect(yAxis.data).toEqual(['未达预期', '符合预期', '超越预期']);
    expect(series[0].data).toEqual(['符合预期', '符合预期', '符合预期', '符合预期']);

    const chart = render(view.option);
    try {
      const ys = ['2020年中', '2021年中', '2022年中', '2023年中'].map((time) => {
        const point = chart.convertToPixel({ xAxisIndex: 0, yAxisIndex: 0 }, [time, '符合预期']) as number[];
        return point[1];
      });
      expect(new Set(ys.map((y) => Math.round(y))).size).toBe(1);
      const svg = chart.renderToSVGString();
      expect(svg).toContain('>未达预期<');
      expect(svg).toContain('>符合预期<');
      expect(svg).toContain('>超越预期<');
    } finally {
      chart.dispose();
    }
  });

  it('keeps an unknown grade, appends it above the declared ticks, and warns', () => {
    const view = chartOf({
      type: 'line',
      axisYCategories: ['未达预期', '符合预期', '超越预期'],
      data: [
        { time: '2020年中', value: '符合预期' },
        { time: '2021年中', value: '达标' },
        { time: '2022年中', value: '符合预期' },
      ],
    });
    const yAxis = view.option.yAxis as { data: string[] };
    const series = view.option.series as { data: string[] }[];
    expect(yAxis.data).toEqual(['未达预期', '符合预期', '超越预期', '达标']);
    expect(series[0].data).toEqual(['符合预期', '达标', '符合预期']);
    expect(view.warnings?.some((warning) => warning.includes('达标'))).toBe(true);

    const chart = render(view.option);
    try {
      const known = chart.convertToPixel({ xAxisIndex: 0, yAxisIndex: 0 }, ['2020年中', '符合预期']) as number[];
      const extra = chart.convertToPixel({ xAxisIndex: 0, yAxisIndex: 0 }, ['2021年中', '达标']) as number[];
      expect(extra[1]).toBeLessThan(known[1]);
    } finally {
      chart.dispose();
    }
  });

  it('shares one grade scale across grouped series', () => {
    const view = chartOf({
      type: 'line',
      axisYCategories: ['未达预期', '符合预期', '超越预期'],
      data: [
        { time: '2020', value: '符合预期', group: '甲' },
        { time: '2021', value: '超越预期', group: '甲' },
        { time: '2020', value: '未达预期', group: '乙' },
        { time: '2021', value: '符合预期', group: '乙' },
      ],
    });
    const series = view.option.series as { name: string; data: string[] }[];
    const yAxis = view.option.yAxis as { data: string[] };
    expect(series.map((item) => item.name)).toEqual(['甲', '乙']);
    expect(series[0].data).toEqual(['符合预期', '超越预期']);
    expect(series[1].data).toEqual(['未达预期', '符合预期']);
    expect(yAxis.data).toEqual(['未达预期', '符合预期', '超越预期']);

    const tooltip = view.option.tooltip as { formatter: (params: unknown) => string };
    const tip = tooltip.formatter([
      { axisValue: '2020', seriesName: '甲', data: '符合预期', marker: '' },
      { axisValue: '2020', seriesName: '乙', data: '未达预期', marker: '' },
    ]);
    expect(tip).toContain('甲');
    expect(tip).toContain('符合预期');
    expect(tip).toContain('乙');
    expect(tip).toContain('未达预期');
  });

  it('draws a horizontal bar with grades increasing left to right', () => {
    const view = chartOf({
      type: 'bar',
      axisXCategories: ['未达预期', '符合预期', '超越预期'],
      axisXTitle: '等级',
      data: [
        { category: '张三', value: '超越预期' },
        { category: '李四', value: '未达预期' },
        { category: '王五', value: '符合预期' },
      ],
    });
    const xAxis = view.option.xAxis as { type: string; data: string[]; inverse?: boolean; axisLabel: { interval: number; hideOverlap: boolean } };
    const yAxis = view.option.yAxis as { type: string; data: string[]; inverse: boolean };
    expect(xAxis.type).toBe('category');
    expect(xAxis.data).toEqual(['未达预期', '符合预期', '超越预期']);
    expect(xAxis.inverse).not.toBe(true);
    expect(xAxis.axisLabel.interval).toBe(0);
    expect(xAxis.axisLabel.hideOverlap).toBe(false);
    expect(yAxis.type).toBe('category');
    expect(yAxis.data).toEqual(['张三', '李四', '王五']);
    expect(yAxis.inverse).toBe(true);

    const chart = render(view.option, 720, 420);
    try {
      const svg = chart.renderToSVGString();
      const bars = [...svg.matchAll(/<path d="M([\d.]+) ([\d.]+)l([\d.]+) 0l0 ([\d.]+)l-[\d.]+ 0Z" fill="(?!#000)[^"]+"/g)].map((match) => ({
        x: Number(match[1]),
        y: Number(match[2]),
        width: Number(match[3]),
        height: Number(match[4]),
      }));
      expect(bars.length).toBe(3);
      for (const bar of bars) expect(bar.width).toBeGreaterThan(bar.height);
      const byY = [...bars].sort((a, b) => a.y - b.y);
      expect(byY[0].width).toBeGreaterThan(byY[2].width);
      expect(byY[2].width).toBeGreaterThan(byY[1].width);
      const left = chart.convertToPixel({ xAxisIndex: 0, yAxisIndex: 0 }, ['未达预期', '张三']) as number[];
      const right = chart.convertToPixel({ xAxisIndex: 0, yAxisIndex: 0 }, ['超越预期', '张三']) as number[];
      expect(right[0]).toBeGreaterThan(left[0]);
      const top = chart.convertToPixel({ xAxisIndex: 0, yAxisIndex: 0 }, ['符合预期', '张三']) as number[];
      const bottom = chart.convertToPixel({ xAxisIndex: 0, yAxisIndex: 0 }, ['符合预期', '王五']) as number[];
      expect(top[1]).toBeLessThan(bottom[1]);
    } finally {
      chart.dispose();
    }
  });

  it('ignores stack on a grade axis and keeps numeric stacking', () => {
    const ordinal = chartOf({
      type: 'area',
      stack: true,
      axisYCategories: ['B', 'A', 'S'],
      data: [
        { time: '2020', value: 'B', group: '甲' },
        { time: '2020', value: 'A', group: '乙' },
      ],
    });
    const ordinalSeries = ordinal.option.series as { stack?: string; areaStyle?: { opacity: number } }[];
    expect(ordinalSeries.every((item) => item.stack == null)).toBe(true);
    expect(ordinalSeries[0].areaStyle?.opacity).toBe(0.18);
    expect(ordinal.warnings?.some((warning) => warning.includes('堆叠') || warning.includes('stack'))).toBe(true);

    const numeric = chartOf({
      type: 'column',
      stack: true,
      data: [
        { category: '甲', value: 3, group: '东' },
        { category: '甲', value: 4, group: '西' },
      ],
    });
    const numericSeries = numeric.option.series as { stack?: string }[];
    expect(numericSeries[0].stack).toBe('total');
    expect(numeric.warnings).toBeUndefined();
  });

  it('turns dataZoom on from the category count, not the grade count', () => {
    const manyGrades = chartOf({
      type: 'line',
      axisYCategories: GRADES,
      data: [
        { time: '2019', value: 'B' },
        { time: '2020', value: 'S' },
      ],
    });
    expect(manyGrades.option.dataZoom).toBeUndefined();

    const manyTimes = chartOf({
      type: 'line',
      axisYCategories: ['未达预期', '符合预期', '超越预期'],
      data: Array.from({ length: 15 }, (_, index) => ({ time: `t${index}`, value: '符合预期' })),
    });
    expect(manyTimes.option.dataZoom).toEqual([
      { type: 'inside' },
      { type: 'slider', height: 18, bottom: 8 },
    ]);
  });

  it('leaves a numeric line unchanged when the new field is absent', () => {
    const view = chartOf({
      type: 'line',
      data: [
        { time: '2019年末', value: 7 },
        { time: '2020年末', value: 13 },
      ],
    });
    const yAxis = view.option.yAxis as { type: string; axisLabel: { hideOverlap: boolean; interval?: number } };
    const series = view.option.series as { data: number[] }[];
    const tooltip = view.option.tooltip as { formatter?: unknown };
    expect(yAxis.type).toBe('value');
    expect(yAxis.axisLabel.hideOverlap).toBe(true);
    expect(yAxis.axisLabel.interval).toBeUndefined();
    expect(series[0].data).toEqual([7, 13]);
    expect(tooltip.formatter).toBeUndefined();
    expect(view.warnings).toBeUndefined();
  });

  it('does not treat the other axis field as a grade scale', () => {
    const line = chartOf({
      type: 'line',
      axisXCategories: ['B', 'S'],
      data: [
        { time: '2019', value: 7 },
        { time: '2020', value: 13 },
      ],
    });
    expect((line.option.yAxis as { type: string }).type).toBe('value');

    const bar = chartOf({
      type: 'bar',
      axisYCategories: ['B', 'S'],
      data: [
        { category: '甲', value: 3 },
        { category: '乙', value: 8 },
      ],
    });
    expect((bar.option.xAxis as { type: string }).type).toBe('value');
  });

  it('builds a grade axis from vis list and comma syntax', () => {
    const listed = chartOf(`vis line
axisYCategories
  - B
  - S
  - A-
data
  - time 2020年末
    value S
`);
    expect((listed.option.yAxis as { data: string[] }).data).toEqual(['B', 'S', 'A-']);
    expect((listed.option.series as { data: string[] }[])[0].data).toEqual(['S']);

    const commas = chartOf(`vis bar
axisXCategories 未达预期,符合预期,超越预期
data
  - category 张三
    value 符合预期
`);
    expect((commas.option.xAxis as { type: string; data: string[] }).type).toBe('category');
    expect((commas.option.xAxis as { data: string[] }).data).toEqual(['未达预期', '符合预期', '超越预期']);
  });

  it('escapes grade text before putting it in the tooltip html', () => {
    const view = chartOf({
      type: 'line',
      axisYCategories: ['B', '<img src=x onerror=alert(1)>'],
      data: [{ time: '<b>2020</b>', value: '<img src=x onerror=alert(1)>' }],
    });
    const tooltip = view.option.tooltip as { formatter: (params: unknown) => string };
    const tip = tooltip.formatter([
      {
        axisValue: '<b>2020</b>',
        seriesName: '<i>甲</i>',
        data: '<img src=x onerror=alert(1)>',
        marker: '<span class="marker"></span>',
      },
    ]);
    expect(tip).toContain('<span class="marker"></span>');
    expect(tip).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(tip).toContain('&lt;b&gt;2020&lt;/b&gt;');
    expect(tip).toContain('&lt;i&gt;甲&lt;/i&gt;');
    expect(tip).not.toContain('<img');
    expect(tip).not.toContain('<b>');
    expect(tip).not.toContain('<i>');
  });

  it('plots grouped rows when group is turned off', () => {
    const view = chartOf({
      type: 'line',
      group: false,
      axisYCategories: ['B', 'S'],
      data: [{ time: '2020', value: 'S', group: 'East' }],
    });
    expect((view.option.series as { data: unknown[] }[])[0].data).toEqual(['S']);
  });

  it('tracks the row axis in horizontal bar tooltips', () => {
    const view = chartOf({
      type: 'bar',
      axisXCategories: ['未达预期', '符合预期', '超越预期'],
      data: [{ category: '张三', value: '超越预期' }],
    });
    expect((view.option.tooltip as { axisPointer?: { axis?: string } }).axisPointer?.axis).toBe('y');

    const line = chartOf({
      type: 'line',
      axisYCategories: ['B', 'S'],
      data: [{ time: '2020', value: 'S' }],
    });
    expect((line.option.tooltip as { axisPointer?: { axis?: string } }).axisPointer?.axis).toBe('x');
  });

  it('matches a numeric comma tick with the parsed data value', () => {
    const view = chartOf(`vis line
axisYCategories 1.0, 2.0
data
  - time 2020
    value 1.0
`);
    expect((view.option.yAxis as { data: string[] }).data).toEqual(['1.0', '2.0']);
    expect((view.option.series as { data: string[] }[])[0].data).toEqual(['1.0']);
    expect(view.warnings ?? []).toEqual([]);
  });

  it('supports area and column grade axes', () => {
    const area = chartOf({
      type: 'area',
      axisYCategories: ['B', 'A', 'S'],
      data: [
        { time: '2020', value: 'B' },
        { time: '2021', value: 'S' },
      ],
    });
    expect((area.option.yAxis as { type: string }).type).toBe('category');
    expect((area.option.series as { data: string[]; areaStyle?: unknown }[])[0].data).toEqual(['B', 'S']);
    expect((area.option.series as { areaStyle?: unknown }[])[0].areaStyle).toBeTruthy();

    const column = chartOf({
      type: 'column',
      axisYCategories: ['B', 'A', 'S'],
      data: [
        { category: '甲', value: 'B' },
        { category: '乙', value: 'S' },
      ],
    });
    expect((column.option.yAxis as { type: string; data: string[] }).data).toEqual(['B', 'A', 'S']);
    const columnSeries = column.option.series as { data: [string, string][] }[];
    expect(columnSeries[0].data).toEqual([
      ['甲', 'B'],
      ['乙', 'S'],
    ]);

    const chart = render(column.option, 720, 420);
    try {
      const svg = chart.renderToSVGString();
      const bars = [...svg.matchAll(/<path d="M([\d.]+) ([\d.]+)l([\d.]+) 0l0 -?([\d.]+)l-[\d.]+ 0Z" fill="(?!#000)[^"]+"/g)].map((match) => ({
        height: Number(match[4]),
      }));
      expect(bars).toHaveLength(2);
      expect(bars[0].height).toBeGreaterThan(0);
      expect(bars[1].height).toBeGreaterThan(bars[0].height);
    } finally {
      chart.dispose();
    }
  });
});
