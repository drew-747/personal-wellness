// Small SVG charts. Each returned node carries `.rows`, which the card turns into a table view.
const NS = 'http://www.w3.org/2000/svg';
const COLORS = ['var(--series, var(--cream))', 'var(--blue)'];

function make(node, attrs, kids) {
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...kids.flat(9).filter(k => k != null && k !== false));
  return node;
}
export const el = (tag, attrs, ...kids) => make(document.createElement(tag), attrs, kids);
export const svg = (tag, attrs, ...kids) => make(document.createElementNS(NS, tag), attrs, kids);

const tip = document.getElementById('tip');
export function showTip(x, y, title, lines) {
  tip.replaceChildren(...lines.map(l => el('b', {}, l)), el('span', {}, title));
  tip.hidden = false;
  const { width, height } = tip.getBoundingClientRect();
  tip.style.left = Math.max(8, Math.min(innerWidth - width - 8, x + 14)) + 'px';
  tip.style.top = Math.max(8, y - height - 12) + 'px';
}
export const hideTip = () => { tip.hidden = true; };
const hover = (title, line) => ({
  onpointermove: e => showTip(e.clientX, e.clientY, title, [line]), onpointerleave: hideTip });

/** Redraws whenever its width changes. */
function plot(height, label, draw) {
  const box = el('div', { class: 'plot', style: `height:${height}px` });
  let last = 0;
  new ResizeObserver(() => {
    const w = box.clientWidth;
    if (w && w !== last) { last = w; box.replaceChildren(draw(w, height, svg('svg', { width: w, height, role: 'img', tabindex: 0, 'aria-label': label }))); }
  }).observe(box);
  return box;
}

/** The axis covers at least `room` (5% of the value by default), so a tiny change does not fill the chart. */
export function scale(values, fromZero, room = Math.max(...values.map(Math.abs)) * .05) {
  let lo = Math.min(...values), hi = Math.max(...values);
  const pad = fromZero ? 0 : (room - (hi - lo)) / 2;
  if (pad > 0) { lo = lo >= 0 ? Math.max(0, lo - pad) : lo - pad; hi += pad; }
  if (fromZero) lo = 0;
  if (hi === lo) hi = lo + 1;
  const raw = (hi - lo) / 3, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].find(s => s * mag >= raw) * mag;
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step - 1e-9) * step;
  const ticks = [];
  for (let t = lo; t <= hi + step / 2; t += step) ticks.push(+t.toFixed(6));
  return { lo, hi, ticks };
}

/** Pointer and arrow keys both step through the data, showing every series at that point. */
function readout(root, n, xOf, top, bottom, describe, mark) {
  const line = svg('line', { y1: top, y2: bottom, stroke: '#fff', 'stroke-opacity': .5, visibility: 'hidden' });
  root.append(line);
  let at = n - 1;
  const show = i => {
    at = Math.max(0, Math.min(n - 1, i));
    const r = root.getBoundingClientRect(), [title, lines] = describe(at);
    if (root.sync) root.sync(xOf(at));
    if (mark) mark(at); else { line.setAttribute('x1', xOf(at)); line.setAttribute('x2', xOf(at)); line.setAttribute('visibility', 'visible'); }
    showTip(r.left + xOf(at), r.top + top + 24, title, lines);
  };
  const hide = () => { root.sync?.(null); hideTip(); line.setAttribute('visibility', 'hidden'); mark?.(-1); };
  root.addEventListener('pointermove', e => {
    const x = e.clientX - root.getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(xOf(i) - x) < Math.abs(xOf(best) - x)) best = i;
    show(best);
  });
  root.addEventListener('pointerleave', hide);
  root.addEventListener('blur', hide);
  root.addEventListener('keydown', e => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (d) { e.preventDefault(); show(at + d); }
  });
}

function axes(root, s, y, left, w, fmt) {
  for (const t of s.ticks) root.append(
    svg('line', { x1: left, x2: w, y1: y(t), y2: y(t), stroke: '#fff', 'stroke-opacity': .13 }),
    svg('text', { x: left - 8, y: y(t) + 4, 'text-anchor': 'end' }, fmt(t)));
}
function xLabels(root, labels, xOf, w, h) {
  const gap = 16 + 7 * Math.max(...labels.map(l => l.length));
  let last = -Infinity;
  labels.forEach((l, i) => {
    const x = Math.max(12, Math.min(w - 14, xOf(i)));
    if (!l || x - last < gap) return;
    last = x;
    root.append(svg('text', { x, y: h - 4, 'text-anchor': 'middle' }, l));
  });
}
const empty = text => el('p', { class: 'empty' }, text);

/** series: [{ name, values }], up to two. `band` is a per-point [low, high]; `goal` is { value, name }. */
export function lines({ series, labels, titles = labels, fmt = String, tick = fmt, height = 190, zero, room, band, goal, x, sync, markers=[], none = 'No readings in this period.' }) {
  const all = series.flatMap(s => s.values).filter(v => v != null);
  if (all.length < 2) return empty(all.length ? `One reading so far: ${fmt(all[0])}. The line starts with the second.` : none);
  const spread = [...all, ...(band ?? []).flat().filter(v => v != null), ...(goal ? [goal.value] : [])];
  const chart = plot(height, series.map(s => s.name).join(' and ') + ' over time. Use the arrow keys to read values.', (w, h, root) => {
    const s = scale(spread, zero, room), left = 14 + 7.2 * Math.max(...s.ticks.map(t => tick(t).length)), top = 10, bottom = h - 24, right = w - 10;
    const n = labels.length, x0 = sync ? 0 : x ? x[0] : 0, x1 = sync ? 1440 : x ? x.at(-1) : n - 1;
    const xOf = i => left + ((x ? x[i] : i) - x0) / ((x1 - x0) || 1) * (right - left);
    const y = v => bottom - (v - s.lo) / (s.hi - s.lo) * (bottom - top);
    axes(root, s, y, left, w, tick);
    if (sync) {
      root.dataset.sync=sync;
      const guide=svg('line',{y1:top,y2:bottom,stroke:'#fff',opacity:.6,visibility:'hidden'});
      root.append(guide);
      root.cursor=minute=>{
        guide.setAttribute('visibility',minute==null?'hidden':'visible');
        for (const a of ['x1','x2']) guide.setAttribute(a,left+minute/1440*(right-left));
      };
      root.sync=pos=>document.querySelectorAll('svg[data-sync]').forEach(other=>{
        if(other!==root && other.dataset.sync===sync) other.cursor(pos==null?null:1440*(pos-left)/(right-left));
      });
      for (const m of markers) {
        const x=left+m.minute/1440*(right-left);
        root.append(svg('line',{x1:x,x2:x,y1:top,y2:bottom,stroke:'var(--cream)','stroke-dasharray':'3 5'},svg('title',{},m.name)));
      }
    }
    if (band) {
      const pts = band.map((b, i) => b?.[0] != null && b[1] != null ? [xOf(i), y(b[0]), y(b[1])] : null).filter(Boolean);
      if (pts.length > 1) root.append(svg('path', { fill: '#fff', 'fill-opacity': .13, d: 'M' + pts.map(p => `${p[0]},${p[2]}`).join('L') + 'L' + pts.reverse().map(p => `${p[0]},${p[1]}`).join('L') + 'Z' }));
    }
    if (goal) root.append(svg('line', { x1: left, x2: w, y1: y(goal.value), y2: y(goal.value), stroke: '#d3dfff', 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }),
      svg('text', { x: w, y: y(goal.value) - 6, 'text-anchor': 'end' }, goal.name));
    series.forEach((line, k) => {
      const pts = line.values.map((v, i) => v == null ? null : [xOf(i), y(v)]).filter(Boolean);
      if (!pts.length) return;
      const d = 'M' + pts.map(p => p.map(v => v.toFixed(1)).join()).join('L');
      if (series.length === 1) root.append(svg('path', { d: `${d}L${pts.at(-1)[0]},${bottom}L${pts[0][0]},${bottom}Z`, fill: COLORS[k], 'fill-opacity': .1 }));
      root.append(svg('path', { d, fill: 'none', stroke: COLORS[k], 'stroke-dasharray':k?'6 4':null, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }),
        svg('circle', { cx: pts.at(-1)[0], cy: pts.at(-1)[1], r: 4.5, fill: COLORS[k], stroke: '#1c46a4', 'stroke-width': 2 }));
    });
    xLabels(root, labels, xOf, w, h);
    readout(root, n, xOf, top, bottom, i => [titles[i], series.map(l => (series.length > 1 ? l.name + ': ' : '') + (l.values[i] == null ? 'no reading' : fmt(l.values[i])))]);
    return root;
  });
  const node = series.length > 1 ? el('div', {}, el('div', { class: 'legend' }, series.map((s, k) => el('span', {}, el('i', { style: `background:${COLORS[k]}` }), s.name))), chart) : chart;
  node.rows = { head: ['When', ...series.map(s => s.name), ...(band ? ['Usual range'] : [])],
    rows: titles.map((t, i) => [t, ...series.map(s => s.values[i] == null ? '–' : fmt(s.values[i])), ...(band ? [band[i]?.[0] ? band[i].map(fmt).join(' to ') : '–'] : [])]) };
  return node;
}

export function columns({ name, values, labels, titles = labels, fmt = String, tick = fmt, height = 190, goal, mark = values.length - 1, none = 'No readings in this period.' }) {
  const all = values.filter(v => v != null);
  if (!all.length || !all.some(Boolean)) return empty(none);
  const node = plot(height, name + '. Use the arrow keys to read values.', (w, h, root) => {
    const s = scale([...all, ...(goal ? [goal.value] : [])], true), left = 14 + 7.2 * Math.max(...s.ticks.map(t => tick(t).length)), top = 12, bottom = h - 24;
    const slot = (w - left) / values.length, bar = Math.max(2, Math.min(24, slot - 3)), xOf = i => left + slot * (i + .5);
    const y = v => bottom - v / s.hi * (bottom - top);
    axes(root, s, y, left, w, tick);
    const bars = values.map((v, i) => {
      if (!v) return null;
      const r = Math.min(4, bar / 2, bottom - y(v)), x = xOf(i) - bar / 2;
      return svg('path', { d: `M${x},${bottom}V${y(v) + r}q0,${-r} ${r},${-r}h${bar - 2 * r}q${r},0 ${r},${r}V${bottom}Z`, fill: i === mark ? 'var(--blue)' : 'var(--cream)' });
    });
    root.append(...bars.filter(Boolean));
    if (goal) root.append(svg('line', { x1: left, x2: w, y1: y(goal.value), y2: y(goal.value), stroke: '#d3dfff', 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }),
      svg('text', { x: w, y: y(goal.value) - 6, 'text-anchor': 'end', class: 'strong' }, goal.name));
    xLabels(root, labels, xOf, w, h);
    readout(root, values.length, xOf, top, bottom, i => [titles[i], [values[i] == null ? 'No reading' : fmt(values[i])]],
      at => bars.forEach((b, i) => b?.setAttribute('opacity', at < 0 || i === at ? 1 : .55)));
    return root;
  });
  node.rows = { head: ['When', name], rows: titles.map((t, i) => [t, values[i] == null ? '–' : fmt(values[i])]) };
  return node;
}

/** items: [{ label, value, text }] */
export function bars(items, { max, label = '92px', head = ['Name', 'Value'] } = {}) {
  const top = max ?? Math.max(1e-9, ...items.map(i => i.value || 0));
  const node = el('div', { class: 'bars', style: `--label:${label}` }, items.map(i => el('div', { class: 'bar', ...hover(i.label, i.text) },
    el('span', {}, i.label), el('i', {}, i.value ? el('i', { style: `width:${Math.min(100, i.value / top * 100)}%` }) : null), el('b', {}, i.text))));
  node.rows = { head, rows: items.map(i => [i.label, i.text]) };
  return node;
}

export function ring(value, caption = 'of 100') {
  const c = 2 * Math.PI * 44;
  return el('div', { class: 'ring', role: 'img', 'aria-label': `${value ?? 'No value'} ${caption}` },
    svg('svg', { viewBox: '0 0 100 100' }, svg('circle', { cx: 50, cy: 50, r: 44, fill: 'none', stroke: 'var(--track)', 'stroke-width': 7.5 }),
      value ? svg('circle', { cx: 50, cy: 50, r: 44, fill: 'none', stroke: 'var(--cream)', 'stroke-width': 7.5, 'stroke-linecap': 'round', 'stroke-dasharray': `${c * value / 100} ${c}` }) : null),
    el('div', {}, el('b', {}, value ?? '–'), el('span', {}, caption)));
}

export function route(points) {
  const k = Math.cos(points[0][0] * Math.PI / 180), xs = points.map(p => p[1] * k), ys = points.map(p => -p[0]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), size = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0) || 1;
  const at = i => [(xs[i] - x0) / size * 100, (ys[i] - y0) / size * 100], wide = (Math.max(...xs) - x0) / size * 100, tall = (Math.max(...ys) - y0) / size * 100;
  const dot = (i, fill) => svg('circle', { cx: at(i)[0], cy: at(i)[1], r: 2.6, fill, stroke: '#1c46a4', 'stroke-width': 1 });
  return svg('svg', { viewBox: `-5 -5 ${wide + 10} ${tall + 10}`, style: 'width:100%;height:200px;margin:auto 0', role: 'img', 'aria-label': 'Shape of the route' },
    svg('path', { d: 'M' + points.map((_, i) => at(i).map(v => v.toFixed(2)).join()).join('L'), fill: 'none', stroke: 'var(--cream)', 'stroke-width': 1.6, 'stroke-linejoin': 'round' }), dot(0, 'var(--blue)'), dot(points.length - 1, 'var(--cream)'));
}
