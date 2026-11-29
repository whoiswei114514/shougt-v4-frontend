import {
  MICRO_SPATIAL_H,
  MICRO_SPATIAL_W,
  getActiveWatermarkFrame,
  getActiveWatermarkMarker,
  isWatermarkDark,
  microShardBits,
  subscribeWatermarkFrame,
} from './watermarkRuntime';

export type LayerChar = [number, string];

export interface TwoLayerPayload {
  v: number;
  len: number;
  layers: [LayerChar[], LayerChar[]];
}

export interface SegmentedSvgOptions {
  fontSize?: number;
  fontWeight?: string;
  maxWidth?: number;
  monospaced?: boolean;
  lineHeight?: number;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
let measureCtx: CanvasRenderingContext2D | null | undefined;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (measureCtx !== undefined) return measureCtx;
  if (typeof document === 'undefined') {
    measureCtx = null;
    return null;
  }
  const canvas = document.createElement('canvas');
  measureCtx = canvas.getContext('2d');
  return measureCtx;
}

function randomInt(maxExclusive: number): number {
  if (maxExclusive <= 1) return 0;
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] % maxExclusive;
  }
  return Math.floor(Math.random() * maxExclusive);
}

function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function normalizeTwoLayers(payload: TwoLayerPayload | null | undefined, fallbackText: string): LayerChar[][] {
  if (payload && Array.isArray(payload.layers) && payload.layers.length >= 2) {
    const out: LayerChar[][] = [];
    for (const bucket of payload.layers) {
      if (!Array.isArray(bucket) || !bucket.length) continue;
      const cleaned: LayerChar[] = [];
      for (const pair of bucket) {
        if (Array.isArray(pair) && pair.length >= 2 && typeof pair[0] === 'number') {
          cleaned.push([pair[0], String(pair[1])]);
        }
      }
      if (cleaned.length) out.push(cleaned);
    }
    if (out.length) return out;
  }

  const chars = Array.from(fallbackText);
  if (!chars.length) return [];
  if (chars.length === 1) return [[[0, chars[0]]]];

  const bits = chars.map(() => randomInt(2));
  if (bits.every(b => b === bits[0])) {
    bits[randomInt(bits.length)] ^= 1;
  }
  const a: LayerChar[] = [];
  const b: LayerChar[] = [];
  chars.forEach((ch, idx) => (bits[idx] ? b : a).push([idx, ch]));
  return [a, b].filter(group => group.length > 0);
}

function subSplitLayers(coarseLayers: LayerChar[][]): LayerChar[][] {
  const groups: LayerChar[][] = [];
  for (const layer of coarseLayers) {
    if (!layer.length) continue;
    const desired = layer.length === 1 ? 1 : layer.length <= 4 ? 1 + randomInt(2) : 2 + randomInt(2);
    const k = Math.min(desired, layer.length);
    const sub: LayerChar[][] = Array.from({length: k}, () => []);
    const indices = layer.map((_, i) => i);
    shuffle(indices);
    // Guarantee every sub-group starts with at least one character
    for (let g = 0; g < k; g++) {
      sub[g].push(layer[indices[g]]);
    }
    for (let i = k; i < indices.length; i++) {
      sub[randomInt(k)].push(layer[indices[i]]);
    }
    for (const g of sub) {
      if (g.length) groups.push(g);
    }
  }
  // Ensure even a single backend bucket with 2+ chars becomes at least 2 frontend layers
  if (groups.length === 1 && groups[0].length >= 2) {
    const sole = groups[0];
    const pivot = 1 + randomInt(sole.length - 1);
    const first = sole.slice(0, pivot);
    const second = sole.slice(pivot);
    return shuffle([first, second]);
  }
  return shuffle(groups);
}

interface PositionedChar {
  ch: string;
  x: number;
  y: number;
}

function layoutChars(
  groups: LayerChar[][],
  font: string,
  fontSize: number,
  lineHeight: number,
  maxWidth: number,
): {positions: Map<number, PositionedChar>; width: number; height: number} {
  const ctx = getMeasureContext();
  if (ctx) ctx.font = font;
  const all = groups.flat().sort((a, b) => a[0] - b[0]);
  const positions = new Map<number, PositionedChar>();
  let x = 0;
  let line = 0;
  let maxLineW = 0;

  for (const [idx, ch] of all) {
    if (ch === '\r') continue;
    if (ch === '\n') {
      maxLineW = Math.max(maxLineW, x);
      x = 0;
      line += 1;
      continue;
    }
    const measured = ctx ? ctx.measureText(ch).width : (/[\u0000-\u00ff]/.test(ch) ? fontSize * 0.56 : fontSize);
    const advance = Math.max(measured, 1);
    if (maxWidth > 0 && x > 0 && x + advance > maxWidth) {
      maxLineW = Math.max(maxLineW, x);
      x = 0;
      line += 1;
    }
    const baseline = line * lineHeight + Math.round(fontSize * 0.92);
    positions.set(idx, {ch, x: Math.round(x * 100) / 100, y: baseline});
    x += advance;
  }
  maxLineW = Math.max(maxLineW, x);
  return {
    positions,
    width: Math.max(1, Math.ceil(maxLineW) + 2),
    height: Math.max(lineHeight, (line + 1) * lineHeight),
  };
}

interface MicroDot {
  x: number;
  y: number;
  w: number;
  h: number;
}

function collectAlignedMicroDots(width: number, height: number, container: HTMLElement): MicroDot[] {
  const frame = getActiveWatermarkFrame();
  if (!frame?.micro) return [];
  let payloadBits: number[];
  try {
    payloadBits = microShardBits(frame.micro);
  } catch {
    return [];
  }
  const rect = container.getBoundingClientRect();
  const baseLeft = Number.isFinite(rect.left) ? Math.floor(rect.left) : 0;
  const baseTop = Number.isFinite(rect.top) ? Math.floor(rect.top) : 0;
  const cols = MICRO_SPATIAL_W / 4;
  const dots: MicroDot[] = [];

  const startTx = Math.floor(baseLeft / MICRO_SPATIAL_W) * MICRO_SPATIAL_W - baseLeft;
  const startTy = Math.floor(baseTop / MICRO_SPATIAL_H) * MICRO_SPATIAL_H - baseTop;

  for (let ty = startTy; ty < height; ty += MICRO_SPATIAL_H) {
    for (let tx = startTx; tx < width; tx += MICRO_SPATIAL_W) {
      payloadBits.forEach((bit, index) => {
        const col = index % cols;
        const row = Math.floor(index / cols);
        const dx = tx + col * 4 + (bit ? 2 : 0);
        const y0 = ty + row * 4 + 3;
        const y1 = ty + ((row * 4 + 4) % MICRO_SPATIAL_H);
        if (dx + 2 <= 0 || dx >= width) return;
        if (y0 >= 0 && y0 < height) dots.push({x: dx, y: y0, w: 2, h: 1});
        if (y1 >= 0 && y1 < height) dots.push({x: dx, y: y1, w: 2, h: 1});
      });
    }
  }
  return dots;
}

function makeHairlineCurve(width: number, height: number, variant: number, ink: string): SVGPathElement {
  const path = document.createElementNS(SVG_NS, 'path');
  const markerHex = getActiveWatermarkMarker() || 'a5';
  const seed = Number.parseInt(markerHex.slice(0, 6), 16) || 0x5348;
  const phase = ((seed + variant * 73) % 97) / 97;
  const yBase = Math.max(2, Math.min(height - 2, Math.round(height * (0.28 + 0.44 * phase))));
  const amp = Math.max(1.5, Math.min(4, height * 0.16));
  const c1x = Math.round(width * 0.33);
  const c2x = Math.round(width * 0.67);
  const d = variant % 2 === 0
    ? `M 0 ${yBase} C ${c1x} ${Math.max(1, yBase - amp)}, ${c2x} ${Math.min(height - 1, yBase + amp)}, ${width} ${yBase}`
    : `M 0 ${Math.min(height - 1, yBase + amp * 0.5)} Q ${Math.round(width * 0.5)} ${Math.max(1, yBase - amp)}, ${width} ${yBase}`;
  path.setAttribute('d', d);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', `rgba(${ink},.025)`);
  path.setAttribute('stroke-width', '0.65');
  return path;
}

function renderIntoContainer(
  container: HTMLElement,
  layerPayload: TwoLayerPayload | null | undefined,
  fallbackText: string,
  options: SegmentedSvgOptions,
) {
  const coarse = normalizeTwoLayers(layerPayload, fallbackText);
  if (!coarse.length) {
    container.textContent = fallbackText || '';
    return;
  }

  const cs = typeof getComputedStyle === 'function' ? getComputedStyle(container) : null;
  const fontSize = options.fontSize || (cs ? parseFloat(cs.fontSize) : 0) || 14;
  const fontWeight = options.fontWeight || cs?.fontWeight || '400';
  const fontFamily = options.monospaced
    ? 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
    : (cs?.fontFamily || '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif');
  const lineHeight = options.lineHeight || Math.max(fontSize + 4, Math.round(fontSize * 1.45));
  const maxWidth = options.maxWidth || 0;

  const groups = subSplitLayers(coarse);
  const fontCss = `${fontWeight} ${fontSize}px ${fontFamily}`;
  const {positions, width, height} = layoutChars(groups, fontCss, fontSize, lineHeight, maxWidth);

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.style.cssText = 'display:inline-block;vertical-align:middle;max-width:100%;height:auto;overflow:visible;user-select:none';

  const ink = isWatermarkDark() ? '218,230,224' : '45,75,95';
  const dots = collectAlignedMicroDots(width, height, container);
  const dotBuckets: MicroDot[][] = Array.from({length: groups.length}, () => []);
  dots.forEach((dot, idx) => {
    const target = idx < groups.length ? idx : randomInt(groups.length);
    dotBuckets[target].push(dot);
  });

  const nodes: SVGElement[] = [];
  groups.forEach((chars, gIndex) => {
    const g = document.createElementNS(SVG_NS, 'g');
    for (const dot of dotBuckets[gIndex]) {
      const rect = document.createElementNS(SVG_NS, 'rect');
      rect.setAttribute('x', String(dot.x));
      rect.setAttribute('y', String(dot.y));
      rect.setAttribute('width', String(dot.w));
      rect.setAttribute('height', String(dot.h));
      rect.setAttribute('fill', `rgba(${ink},.032)`);
      g.appendChild(rect);
    }
    for (const [charIdx] of chars) {
      const pos = positions.get(charIdx);
      if (!pos || pos.ch === '\n' || pos.ch === '\r') continue;
      const textNode = document.createElementNS(SVG_NS, 'text');
      textNode.setAttribute('x', String(pos.x));
      textNode.setAttribute('y', String(pos.y));
      textNode.setAttribute('fill', 'currentColor');
      textNode.setAttribute('font-size', String(fontSize));
      if (fontWeight !== '400') textNode.setAttribute('font-weight', fontWeight);
      if (options.monospaced) textNode.setAttribute('font-family', fontFamily);
      textNode.textContent = pos.ch;
      g.appendChild(textNode);
    }
    nodes.push(g);
  });

  if (nodes.length >= 2) {
    const curveCount = Math.min(2, nodes.length - 1);
    for (let c = 0; c < curveCount; c++) {
      const pos = 1 + randomInt(nodes.length - 1);
      nodes.splice(pos, 0, makeHairlineCurve(width, height, c, ink));
    }
  } else if (nodes.length === 1) {
    nodes.push(makeHairlineCurve(width, height, 0, ink));
  }

  for (const node of nodes) svg.appendChild(node);
  container.replaceChildren(svg);
}

export function mountSegmentedSvg(
  container: HTMLElement,
  layerPayload: TwoLayerPayload | null | undefined,
  fallbackText: string | number | null | undefined,
  options: SegmentedSvgOptions = {},
): () => void {
  const text = fallbackText === null || fallbackText === undefined ? '' : String(fallbackText);
  const paint = () => {
    if (!container.isConnected && container.children.length > 0) return;
    renderIntoContainer(container, layerPayload, text, options);
  };
  paint();
  let raf = typeof requestAnimationFrame === 'function'
    ? requestAnimationFrame(() => {
      raf = 0;
      if (container.isConnected) paint();
    })
    : 0;
  const unsub = subscribeWatermarkFrame(() => {
    if (!container.isConnected) {
      unsub();
      return;
    }
    paint();
  });
  return () => {
    if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
    unsub();
  };
}

export function createSegmentedSvgNode(
  layerPayload: TwoLayerPayload | null | undefined,
  fallbackText: string | number | null | undefined,
  options: SegmentedSvgOptions = {},
): HTMLSpanElement {
  const host = document.createElement('span');
  host.style.cssText = 'display:inline-block;vertical-align:middle;max-width:100%';
  const text = fallbackText === null || fallbackText === undefined ? '' : String(fallbackText);
  const paint = () => renderIntoContainer(host, layerPayload, text, options);
  const unsub = subscribeWatermarkFrame(() => {
    if (!host.isConnected) {
      unsub();
      return;
    }
    paint();
  });
  queueMicrotask(() => {
    paint();
  });
  paint();
  return host;
}
