import { el,svg } from './charts.js';
// ---------- formatting ----------
const at = iso => new Date(iso + 'T12:00');
const say = (iso, o) => at(iso).toLocaleDateString('en', o);
const short = iso => say(iso, { month: 'short', day: 'numeric' });
const full = iso => say(iso, { weekday: 'long', month: 'short', day: 'numeric' });
const weekday = iso => say(iso, { weekday: 'short' });
const shift = (iso, n) => { const d = at(iso); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv'); };
const num = (v, digits = 0) => v == null ? '–' : v.toLocaleString('en', { maximumFractionDigits: digits });
const hm = s => { if (s == null) return '–'; const m = Math.round(s / 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
const ms = s => { s = Math.round(s); return s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const clock = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const unit = (u, d) => v => `${num(v, d)} ${u}`;
const mean = xs => { xs = xs.filter(x => x != null); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null; };
const sum = xs => xs.reduce((a, b) => a + (b || 0), 0);
const cap = s => s[0].toUpperCase() + s.slice(1);
const WORDS = 'Zero One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve'.split(' ');

const PATHS = {
  home: 'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z', strength: 'M6 6v12M3 9v6M18 6v12M21 9v6M6 12h12',
  workouts: 'M14.5 5.5a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2zM7 9.5l4-2 3.5 1.5L12 13.5l3.5 2.5-.5 5.5M12 13.5L9.5 17 5 18M14.5 9l2 2.5H20',
  recovery: 'M12 20S3.5 14.8 3.5 8.9A4.6 4.6 0 0 1 12 6.4a4.6 4.6 0 0 1 8.500 2.5C20.500 14.800 12 20 12 20zM7 11h2.500l1.500-2.500 2 4.500 1.500-2H17',
  body: 'M12 7a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM5 10c4.500 1.300 9.500 1.300 14 0M9.500 11v5L8 22M14.500 11v5l1.500 6M9.500 16h5',
  fuel: 'M7 3v7a2.500 2.500 0 0 1-5 0V3M4.500 3v18M17 21v-7h-3V8c0-3 1.500-5 4-5v18z', trends: 'M3 3v18h18M7 15l4-5 3 3 6-8',
  calendar: 'M4 6h16v15H4zM4 10.500h16M8.500 3v4M15.500 3v4', table: 'M3 5h18v14H3zM3 10h18M3 14.500h18M10 5v14', left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7',
  refresh: 'M20 11a8 8 0 1 0-1.500 6M20 4v7h-7',
};
const icon = name => svg('svg', { viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true' }, svg('path', { d: PATHS[name] }));

function card(title, { w = 4, h = 1, pill } = {}, ...kids) {
  const content = kids.flat(9).filter(Boolean), charts = content.filter(k => k.rows);
  const top = el('div', { class: 'top' }, el('h2', {}, title), pill ? el('span', { class: 'pill' }, pill) : null);
  const node = el('section', { class: w > 5 ? 'card wide' : 'card', style: `--w:${w};--h:${h}` }, top, content);
  if (charts.length) {
    let table;
    top.append(el('button', { class: 'flip', 'aria-pressed': 'false', 'aria-label': `Show ${title} as a table`, title: 'Show as a table', onclick: e => {
      if (table) { table.remove(); table = null; } else {
        table = el('div', { class: 'table', tabindex: 0 }, charts.map(({ rows: { head, rows } }) => el('table', {}, el('thead', {}, el('tr', {}, head.map(x => el('th', {}, x)))),
          el('tbody', {}, [...rows].reverse().map(r => el('tr', {}, r.map(c => el('td', {}, c))))))));
        charts[0].before(table);
      }
      charts.forEach(c => { c.hidden = !!table; });
      e.currentTarget.setAttribute('aria-pressed', !!table);
    } }, icon('table')));
  }
  if (charts.length) top.append(el('button',{class:'flip expand','aria-label':'Expand '+title,'aria-pressed':'false',onclick:e=>{
    const on=node.classList.toggle('expanded');
    e.currentTarget.setAttribute('aria-pressed',String(on));
    e.currentTarget.setAttribute('aria-label',(on?'Restore ':'Expand ')+title);
    node.scrollIntoView({block:'nearest'});
  }},'⤢'));
  node.dataset.metric=title;
  return node;
}
const tile = (value, label, part) => el('div', { class: 'tile' }, el('b', {}, value), el('span', {}, label), part == null ? null : el('div', { class: 'meter' }, el('i', { style: `width:${Math.min(100, part * 100)}%` })));
const tiles = (...t) => { // leave out what this watch does not measure
  const known = t.flat().filter(x => x && x.firstChild.textContent !== '–');
  return known.length ? el('div', { class: 'tiles' }, known) : nothing('Nothing recorded yet.');
};
const big = (value, note) => el('p', { class: 'big' }, value, el('small', {}, note));
const fine = text => el('p', { class: 'fine' }, text);
const nothing = text => el('p', { class: 'empty' }, text);
const grid = (...cards) => el('div', { class: 'grid' }, cards.flat().filter(Boolean));

export { at,say,short,full,weekday,shift,num,hm,ms,clock,unit,mean,sum,cap,WORDS,PATHS,icon,card,tile,tiles,big,fine,nothing,grid };
