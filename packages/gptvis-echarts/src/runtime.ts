import * as echarts from 'echarts';
import { buildView, type ViewContext } from './build.js';
import { readConfig } from './parser.js';
import type { VisualizationTheme } from './theme.js';
import { copyText, downloadChart, mountVisShell, type VisShell } from './wrapper.js';
import { DEFAULT_FONT_FAMILY, DEFAULT_TITLE_FONT_SIZE, TITLE_RESERVE_EXTRA } from './titleLayout.js';

const ZOOMABLE = new Set(['flow-diagram', 'network-graph', 'mindmap', 'indented-tree', 'organization-chart', 'fishbone-diagram']);
const SIZE_REBUILD_DELAY = 150;

export interface GPTVisOptions {
  container: string | HTMLElement;
  width?: number;
  height?: number;
  theme?: VisualizationTheme;
  streaming?: boolean;
  wrapper?: boolean;
  locale?: string;
  onStatus?: (status: RenderStatus) => void;
}

export interface RenderStatus {
  state: 'pending' | 'ready' | 'unsupported' | 'error';
  message: string;
  /** Present only when a chart rendered with recoverable issues, such as an unknown grade. */
  warnings?: string[];
}

export class GPTVis {
  private root: HTMLElement;
  private chartHost: HTMLDivElement;
  private fallback: HTMLDivElement;
  private chart: echarts.ECharts | null = null;
  private observer: ResizeObserver | null = null;
  private options: GPTVisOptions;
  private lastInput: unknown;
  private lastOption: Record<string, unknown> | null = null;
  private lastSize = '';
  private layingOut = false;
  private rebuildTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  private shell: VisShell | null = null;
  private zoom = 1;
  private sourceText = '';

  constructor(options: GPTVisOptions) {
    this.options = options;
    const container = resolveContainer(options.container);
    container.replaceChildren();
    if (options.wrapper) {
      this.shell = mountVisShell(container, options.locale, {
        download: () => downloadChart('gptvis', this.chart, this.fallback),
        copy: () => {
          void copyText(this.sourceText);
        },
        zoomIn: () => this.zoomTo(this.getZoom() * 1.2),
        zoomOut: () => this.zoomTo(this.getZoom() / 1.2),
      });
    }
    this.root = document.createElement('div');
    this.root.className = 'gve-root';
    this.chartHost = document.createElement('div');
    this.chartHost.className = 'gve-chart';
    this.fallback = document.createElement('div');
    this.fallback.className = 'gve-fallback';
    this.fallback.hidden = true;
    this.root.append(this.chartHost, this.fallback);
    (this.shell?.chartSlot ?? container).append(this.root);
    ensureStyles();
    this.observer = new ResizeObserver(() => {
      this.relayout();
    });
    this.observer.observe(this.root);
  }

  render(input: string | Record<string, unknown>): void {
    this.cancelRebuild();
    this.lastInput = input;
    this.sourceText = typeof input === 'string' ? input : JSON.stringify(input, null, 2);
    this.shell?.setSource(this.sourceText);
    const configType = readConfig(input, { streaming: this.options.streaming }).type;
    this.shell?.setZoomVisible(ZOOMABLE.has(configType));
    const context = this.viewContext();
    let view;
    try {
      view = buildView(input, context);
    } catch (error) {
      const message = error instanceof Error ? error.message : '图表渲染失败';
      this.showFallback(`<div class="gve-status"><p>${escape(message)}</p></div>`, 'transparent');
      this.options.onStatus?.({ state: 'error', message });
      return;
    }

    this.root.style.background = view.background;
    if (view.kind === 'echarts') {
      this.fallback.hidden = true;
      this.fallback.innerHTML = '';
      this.chartHost.hidden = false;
      if (!this.chart) this.chart = echarts.init(this.chartHost, undefined, { renderer: 'canvas' });
      this.lastOption = view.option;
      this.lastSize = sizeKey(context);
      this.fitChart();
      this.chart.setOption(view.option, { notMerge: true, lazyUpdate: false });
      this.relayout();
      if (this.zoom !== 1) this.applyZoom();
      this.options.onStatus?.({
        state: 'ready',
        message: view.message,
        ...(view.warnings?.length ? { warnings: view.warnings } : {}),
      });
      return;
    }

    this.chart?.dispose();
    this.chart = null;
    this.lastOption = null;
    this.showFallback(view.html, view.background);
    const state = view.kind === 'pending' ? 'pending' : view.kind === 'error' ? 'unsupported' : 'ready';
    this.options.onStatus?.({ state, message: view.message });
  }

  resize(): void {
    this.relayout();
  }

  zoomTo(zoom: number): void {
    if (!Number.isFinite(zoom)) return;
    this.zoom = Math.min(4, Math.max(0.25, zoom));
    this.applyZoom();
  }

  getZoom(): number {
    if (!this.chart) return this.zoom;
    const option = this.chart.getOption() as { series?: { zoom?: number }[] };
    const zoom = option.series?.[0]?.zoom;
    return typeof zoom === 'number' ? zoom : this.zoom;
  }

  private applyZoom(): void {
    if (this.chart && this.lastOption && Array.isArray(this.lastOption.series)) {
      const first = this.lastOption.series[0];
      if (first && typeof first === 'object') {
        (first as { zoom?: number }).zoom = this.zoom;
        this.chart.setOption({ series: [{ zoom: this.zoom }] });
      }
      this.fallback.style.transform = '';
      return;
    }
    this.fallback.style.transform = this.zoom === 1 ? '' : `scale(${this.zoom})`;
    this.fallback.style.transformOrigin = 'center top';
  }

  private fitChart(): void {
    if (!this.chart) return;
    const width = this.root.clientWidth;
    const height = this.root.clientHeight;
    if (width < 2 || height < 2) return;
    if (this.chart.getWidth() === width && this.chart.getHeight() === height) return;
    this.chart.resize({ width, height });
  }

  private relayout(): void {
    if (this.layingOut || !this.chart || !this.lastOption) return;
    const canvasWidth = this.root.clientWidth;
    const canvasHeight = this.root.clientHeight;
    if (canvasWidth < 2 || canvasHeight < 2) return;
    this.layingOut = true;
    try {
      if (this.chart.getWidth() !== canvasWidth || this.chart.getHeight() !== canvasHeight) {
        this.chart.resize({ width: canvasWidth, height: canvasHeight });
      }
    } finally {
      this.layingOut = false;
    }

    const context = this.viewContext();
    const size = sizeKey(context);
    if (!size || size === this.lastSize) return;
    this.lastSize = size;
    if (!this.needsSizeRebuild()) return;
    this.scheduleRebuild();
  }

  private viewContext(): ViewContext {
    const box = this.root.getBoundingClientRect();
    return {
      theme: this.options.theme,
      streaming: this.options.streaming,
      width: this.options.width || box.width || undefined,
      height: this.options.height || box.height || undefined,
    };
  }

  private needsSizeRebuild(): boolean {
    const series = this.lastOption?.series;
    if (!Array.isArray(series)) return false;
    return series.some((item) => {
      if (!item || typeof item !== 'object') return false;
      return (item as { layout?: unknown }).layout === 'none';
    });
  }

  private scheduleRebuild(): void {
    this.cancelRebuild();
    this.rebuildTimer = globalThis.setTimeout(() => {
      this.rebuildTimer = null;
      this.rebuildForSize();
    }, SIZE_REBUILD_DELAY);
  }

  private cancelRebuild(): void {
    if (this.rebuildTimer === null) return;
    globalThis.clearTimeout(this.rebuildTimer);
    this.rebuildTimer = null;
  }

  private rebuildForSize(): void {
    if (!this.chart || !this.lastOption || this.lastInput === undefined) return;
    if (!this.needsSizeRebuild()) return;
    const context = this.viewContext();
    const size = sizeKey(context);
    if (!size) return;
    let view;
    try {
      view = buildView(this.lastInput, context);
    } catch {
      return;
    }
    if (view.kind !== 'echarts' || !this.chart) return;
    this.lastOption = view.option;
    this.lastSize = size;
    this.root.style.background = view.background;
    this.fitChart();
    this.chart.setOption(view.option, { notMerge: true, lazyUpdate: false });
    if (this.zoom !== 1) this.applyZoom();
  }

  destroy(): void {
    this.cancelRebuild();
    this.observer?.disconnect();
    this.observer = null;
    this.chart?.dispose();
    this.chart = null;
    if (this.shell) this.shell.destroy();
    else this.root.remove();
    this.shell = null;
  }

  private showFallback(html: string, background: string): void {
    this.chartHost.hidden = true;
    this.fallback.hidden = false;
    this.fallback.style.background = background;
    this.fallback.innerHTML = html;
  }
}

function resolveContainer(container: string | HTMLElement): HTMLElement {
  if (typeof container !== 'string') return container;
  const element = document.querySelector(container);
  if (!(element instanceof HTMLElement)) throw new Error(`找不到容器：${container}`);
  return element;
}

function sizeKey(context: ViewContext): string {
  if (!context.width || !context.height) return '';
  return `${context.width}x${context.height}`;
}

function escape(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
}

const STYLE_ID = 'gve-styles';

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = PACKAGE_STYLES;
  document.head.append(style);
}

export const PACKAGE_STYLES = `
.gve-root, .gve-chart, .gve-fallback { width: 100%; height: 100%; min-height: 280px; }
.gve-root { position: relative; overflow: hidden; }
.gve-fallback { overflow: auto; }
.gve-fallback h3, .gve-summary h3, .gve-table h3, .gve-cloud h3, .gve-venn h3, .gve-svgchart h3, .gve-liquid h3 {
  margin: 0; padding: 16px 18px ${TITLE_RESERVE_EXTRA}px; font-size: ${DEFAULT_TITLE_FONT_SIZE}px; font-weight: 600; letter-spacing: 0; font-family: ${DEFAULT_FONT_FAMILY};
}
.gve-status { min-height: 280px; display: grid; place-items: center; align-content: center; gap: 6px; padding: 28px; text-align: center; }
.gve-status p { margin: 0; font-size: 16px; }
.gve-status span { color: inherit; opacity: 0.72; font-size: 13px; }
.gve-table, .gve-summary, .gve-cloud, .gve-venn, .gve-svgchart, .gve-liquid { color: var(--ink); min-height: 100%; }
.gve-table-scroll { overflow: auto; padding: 12px 16px 18px; }
.gve-table table { width: 100%; border-collapse: collapse; font-size: 14px; }
.gve-table th, .gve-table td { text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--line); white-space: nowrap; }
.gve-table th { color: var(--muted); font-weight: 600; font-size: 12px; letter-spacing: 0.04em; }
.gve-table tbody tr:hover td { background: color-mix(in srgb, var(--line) 55%, transparent); }
.gve-summary { padding: 8px 20px 22px; line-height: 1.65; }
.gve-summary p, .gve-summary ul { margin: 10px 0; }
.gve-summary h3, .gve-summary h4, .gve-summary h5 { padding-left: 0; padding-right: 0; }
.gve-summary code { font-family: "IBM Plex Mono", ui-monospace, monospace; font-size: 0.92em; }
.gve-chip { display: inline-flex; align-items: center; gap: 4px; margin: 0 2px; padding: 0 6px; border-radius: 999px; background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent); font-weight: 600; }
.gve-chip.pos, .gve-chip.delta { background: color-mix(in srgb, #2f7d4a 16%, transparent); color: #2f7d4a; }
.gve-chip.neg { background: color-mix(in srgb, #a33b32 16%, transparent); color: #a33b32; }
.gve-chip.eq, .gve-chip.meta { background: color-mix(in srgb, var(--muted) 18%, transparent); color: var(--ink); font-weight: 600; }
.gve-spark { display: inline-block; vertical-align: middle; }
.gve-cloud-board { position: relative; height: 360px; margin: 8px 12px 16px; }
.gve-cloud-board span { position: absolute; line-height: 1; font-weight: 600; white-space: nowrap; }
.gve-liquid { display: grid; justify-items: center; align-content: center; gap: 18px; min-height: 100%; padding: 24px; }
.gve-liquid h3 { padding: 0; }
.gve-liquid-svg { width: min(240px, 72%); height: auto; }
.gve-liquid-svg text { fill: var(--ink); font-size: 28px; font-weight: 600; font-family: ${DEFAULT_FONT_FAMILY}; }
.gve-shell { display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 320px; border: 1px solid rgba(27, 23, 20, 0.12); border-radius: 16px; overflow: hidden; background: #fff; }
.gve-shell-bar { display: flex; justify-content: space-between; gap: 12px; align-items: center; padding: 8px 10px; border-bottom: 1px solid rgba(27, 23, 20, 0.08); }
.gve-shell-tabs, .gve-shell-actions { display: flex; gap: 6px; align-items: center; }
.gve-shell-tab, .gve-shell-icon { border: 0; background: transparent; color: #5c564e; border-radius: 999px; padding: 6px 10px; font: 600 13px/1 ${DEFAULT_FONT_FAMILY}; cursor: pointer; }
.gve-shell-tab.on { background: #1b1714; color: #f7f1e8; }
.gve-shell-chart { flex: 1; min-height: 280px; }
.gve-shell-code { margin: 0; padding: 16px 18px; overflow: auto; flex: 1; white-space: pre-wrap; font: 13px/1.55 "IBM Plex Mono", ui-monospace, monospace; }
.gve-venn svg, .gve-svgchart svg { width: 100%; height: auto; display: block; }
.gve-venn text, .gve-svgchart text { fill: var(--ink); font-size: 13px; font-family: ${DEFAULT_FONT_FAMILY}; }
.gve-venn-name, .gve-bone { font-weight: 600; }
.gve-head { font-size: 13px; font-weight: 600; }
`;
