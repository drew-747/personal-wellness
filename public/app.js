import {book,loadBook,sync,button,actions,link} from './workspace.js';
import {activities,matches,plannedActual,zoneTime,hardLoad,differs,checkins} from './training.js';
import {gym} from './gym.js';
import {planner,races,log,journal} from './planner.js';
import {scanCards,anatomy,progression,running,comparison} from './progress.js';
import {homeCards,journalPage,settings,nutrition,recap,coach} from './coach.js';
import { at,say,short,full,weekday,shift,num,hm,ms,clock,unit,mean,sum,cap,WORDS,PATHS,icon,card,tile,tiles,big,fine,nothing,grid } from './ui.js';
import { el, svg, lines, columns, bars, ring, route, hideTip } from './charts.js';
import { figure } from './body.js';

// ---------- state ----------
let raw, data, state = { range: 28, day: null, activity: null, sport: 'all', month: null };
let page = 'home', cleanup = [], drawing = 0;
const details = new Map(); // activities, days and food logs already fetched

let since = 0, clockGap = 0; // server time of the last new data, and how far this clock is behind the server
const zone = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone);
const api = async query => {
  const r = await fetch(`/api?${query}&tz=${zone}&since=${since}`)
    .catch(() => { throw Error('The dashboard server did not answer. On your computer, start it again with: uv run app.py'); });
  const body = await r.json().catch(() => ({ error: `The server answered ${r.status}. Try again in a minute.` }));
  if (!r.ok) throw Error(body.error);
  return body;
};
const detail = path => {
  if (!details.has(path)) details.set(path, api(path).catch(e => { details.delete(path); throw e; }));
  return details.get(path);
};
const dayOf = iso => data.days.find(d => d.date === iso) ?? { date: iso };
// Days before the first reading are left out, so a new watch does not give mostly empty charts.
const begin = () => Math.max(0, data.days.findIndex(d => d.steps != null || d.sleep != null));
const span = () => data.days.slice(Math.max(begin(), data.days.length - state.range));
const latest = key => data.days.findLast(d => d[key] != null);
const inSpan = a => a.date > shift(data.today, -state.range);

// ---------- pieces ----------
function later(promise, draw) {
  const box = el('div', { style: 'display:contents' }, nothing('Loading…')), run = drawing;
  promise.then(v => { if (run === drawing) box.replaceChildren(...[draw(v)].flat().filter(Boolean)); },
    e => { if (run === drawing) box.replaceChildren(nothing(e.message)); });
  return box;
}
/** A card that fills in once its data arrives, so its table button comes with it. */
function cardLater(promise, title, opts, draw) {
  let node = card(title, opts, nothing('Loading…'));
  const run = drawing;
  promise.then(v => { if (run === drawing) node.replaceWith(card(title, opts, draw(v))); },
    e => { if (run === drawing) node.replaceWith(card(title, opts, nothing(e.message))); });
  return node;
}
function person(options, attrs = {}) {
  const box = el('div', { class: 'figure', ...attrs });
  cleanup.push(figure(box, options));
  return box;
}

/** Days as they are, or weekly averages or totals once there are too many to draw. */
function buckets(key, how, daily = 31) {
  const rows = span(), get = typeof key === 'function' ? key : d => d[key];
  if (rows.length <= daily) return { values: rows.map(get).map(v => v ?? null), labels: rows.map(d => short(d.date)), titles: rows.map(d => full(d.date)) };
  const out = { values: [], labels: [], titles: [] };
  for (let end = rows.length; end >= 7; end -= 7) {
    const week = rows.slice(end - 7, end), vs = week.map(get).filter(v => v != null);
    out.values.unshift(vs.length ? how(vs) : null); out.labels.unshift(short(week[0].date)); out.titles.unshift(`Week of ${short(week[0].date)}`);
  }
  return out;
}
const trend = (name, key, fmt, extra = {}) => { const b = buckets(key, mean, 100); return lines({ series: [{ name, values: b.values }], ...b, fmt, tick: v => num(v, 1), ...extra }); };
const totals = (name, key, fmt, extra = {}) => { const b = buckets(key, sum); return columns({ name, ...b, fmt, tick: v => num(v, 1), ...extra }); };
const perDay = f => { const m = new Map(); data.activities.forEach(a => m.set(a.date, (m.get(a.date) || 0) + (f(a) || 0))); return d => m.get(d.date) ?? 0; };

// ---------- controls ----------
const RANGES = [[28, '28 days'], [90, '90 days'], [365, '1 year']];
const rangeName = () => 'Last ' + RANGES.find(r => r[0] === state.range)[1].replace('1 ', '');
const ranges = () => el('div', { class: 'group', role: 'group', 'aria-label': 'Period' }, RANGES.map(([n, t]) => el('button', { 'aria-pressed': String(state.range === n), onclick: () => { state.range = n; draw(); } }, t)));
const stepper = (label, back, next, atStart, atEnd) => el('div', { class: 'group' },
  el('button', { 'aria-label': 'Earlier', disabled: atStart, onclick: back }, icon('left')), el('span', {}, label), el('button', { 'aria-label': 'Later', disabled: atEnd, onclick: next }, icon('right')));

const weekly = () => state.range > 31 ? 'Per week' : 'Per day';

// ---------- pages ----------
const sleepWords = s => s == null ? 'No sleep recorded.' : s >= 80 ? 'Slept well.' : s >= 60 ? 'Slept okay.' : 'A rough night.';
function readyCard(d, opts) {
  const names = { sleep: 'Sleep score', hrv: 'HRV', rhr: 'Resting pulse', battery: 'Body Battery' };
  return card('Readiness', { pill: 'Estimate', ...opts }, d.ready ? [ring(d.ready.value),
    bars(Object.entries(d.ready.parts).map(([k, v]) => ({ label: names[k], value: v, text: v+'/100' })), { max: 100, label: '98px', head: ['Part', 'Out of 100'] }),
    fine('The average of these parts. Garmin does not share its own Training Readiness score here.')]
    : nothing('This needs at least two of: sleep score, HRV, resting heart rate and Body Battery.'));
}
function nightCard(d, opts) {
  const lanes = [['Awake', 'awake'], ['REM', 'rem'], ['Light', 'light'], ['Deep', 'deep']], total = sum(lanes.map(l => d[l[1]]));
  return card(d.date === data.today ? 'Last night' : `Night to ${short(d.date)}`, { pill: d.sleep ? `${hm(d.sleep)} asleep` : null, ...opts }, d.sleep ? [
    bars(lanes.map(([n, k]) => ({ label: n, value: d[k], text: hm(d[k]) })), { label: '56px', max: total * .7, head: ['Stage', 'Time'] }),
    fine([d.bed && d.wake ? `${d.bed} to ${d.wake}.` : '', d.score ? `Sleep score ${d.score}.` : '', d.feedback ? `${d.feedback}.` : ''].filter(Boolean).join(' '))] : nothing('No sleep was recorded for this night.'));
}
function sessionRow(a, press) {
  return el('li', {}, el('button', { class: 'row', 'aria-pressed': press ? String(state.activity === a.id) : null, onclick: () => press ? press(a) : openActivity(a) },
    el('span', {}, short(a.date)), el('span', {}, a.name + (a.meters ? `, ${num(a.meters / 1000, 1)} km` : '')), el('span', {}, hm(a.seconds))));
}
const openActivity = a => { state.activity = a.id; state.sport = 'all'; if (!inSpan(a)) state.range = a.date > shift(data.today, -90) ? 90 : 365; go('workouts'); };

const stale=()=>!data.demo && (!synced || Date.now()-Date.parse(synced)>86400000 || !!data.problems.Activities);
/** Heart rate and Body Battery through one day. */
function curves(iso) {
  const d=dayOf(iso), info=detail('view=day&date='+iso);
  const markers=data.activities.filter(a=>a.date===iso && a.time).map(a=>({minute:Number(a.time.slice(0,2))*60+Number(a.time.slice(3)),name:a.name}));
  const one=(name,key,more)=>v=>lines({series:[{name,values:v[key].map(p=>p[1])}],sync:'daily',markers,x:v[key].map(p=>p[0]),labels:v[key].map(p=>clock(p[0])),height:200,...more});
  return [cardLater(info,'Heart rate',{w:6,pill:d.rhr?`Resting ${d.rhr}`:null},one('Heart rate','hr',{fmt:unit('bpm'),tick:num,none:'No heart rate for this day yet.'})),
    cardLater(info,'Body Battery',{w:6,pill:d.bbUp?`+${d.bbUp} charged, ${d.bbDown} used`:null},one('Body Battery','battery',{zero:true,none:'No Body Battery for this day yet.'}))];
}
function movement(iso) {
  const d=dayOf(iso), i=data.days.indexOf(d), week=data.days.slice(Math.max(0,i-6),i+1), hours=perDay(a=>a.seconds), load=perDay(a=>a.load);
  const minutes=sum(week.map(x=>(x.moderate||0)+2*(x.vigorous||0))), goal=d.minutesGoal??150;
  return [card(iso===data.today?'Activity today':'Activity',{w:6},tiles(tile(num(d.steps),'steps'),tile(num(d.floors),'floors'),tile(num(d.kcalActive),'active kcal'),tile(num(d.meters/1000||null,1),'km on foot'),tile(num(d.stress),'average stress'),tile(num(d.spo2),'blood oxygen %'))),
    card('Seven days',{w:6},tiles(tile(hm(sum(week.map(hours))),'training time'),tile(num(sum(week.map(load))),'training load'),tile(num(minutes),`of ${goal} intensity minutes`,minutes/goal)))];
}
function feelingCard() {
  const {fresh,tired}=checkins(book.journal,data.days,data.activities), opts={w:12,pill:`${fresh.length+tired.length} check-ins`};
  if (fresh.length<5 || tired.length<5) return card('Check-ins and watch data',opts,nothing(`This compares days you felt fine with days you felt sore or tired. It needs five of each. So far: ${fresh.length} fine, ${tired.length} sore or tired.`));
  const all=[...fresh,...tired], share=xs=>xs.length?`${xs.filter(d=>tired.includes(d)).length} of ${xs.length}`:null, pair=share(all.filter(d=>d.pair)), rest=share(all.filter(d=>!d.pair));
  return card('Check-ins and watch data',opts,
    el('div',{class:'table',tabindex:0},el('table',{},el('thead',{},el('tr',{},['Average',`Good or okay (${fresh.length})`,`Sore or very tired (${tired.length})`].map(t=>el('th',{},t)))),
      el('tbody',{},[['Sleep',d=>d.sleep,hm],['HRV',d=>d.hrv,unit('ms')],['Resting heart rate',d=>d.rhr,unit('bpm')],['Training load, two days before',d=>d.before,num]].map(([name,get,fmt])=>
        el('tr',{},[name,...[fresh,tired].map(g=>{const m=mean(g.map(get));return m==null?'–':fmt(m);})].map(v=>el('td',{},v))))))),
    fine(pair?`After two hard days in a row you logged sore or very tired on ${pair} check-ins.${rest?` Otherwise on ${rest}.`:''}`:'No check-ins after two hard days in a row yet.'),
    fine('A hard day is in the top third of your training days by estimated load. Illness days are left out. Small counts can mislead.'));
}
const pages = {
  training:['Running',()=>running(data,state,ranges,openActivity)],
  planner:['Planner',()=>planner(data,state,openActivity)],
  races:['Races',()=>races(data,state)],
  calendar:['Calendar',()=>planner(data,state,openActivity,true)],
  journal:['Journal',()=>journalPage(data)],
  coach:['Coach',()=>coach(data,stale())],
  settings:['Profile',()=>settings(data)],
  home: ['Today', () => {
    const iso = state.day ?? data.today, now = iso === data.today, d = dayOf(iso), i = data.days.findIndex(x => x.date === iso), mine = data.activities.filter(a => a.date === iso);
    return {
      eyebrow: now ? full(iso) : 'Daily history',
      title: [now ? (book.profile.name ? 'Welcome back, ' + book.profile.name + '.' : 'Your daily briefing') : full(iso)],
      controls: [now ? null : button('Today', () => { state.day = null; draw(); }), stepper(now ? 'Today' : short(iso), () => { state.day = shift(iso, -1); draw(); }, () => { state.day = shift(iso, 1); draw(); }, i <= 0, iso >= data.today)],
      body: now ? grid(homeCards(data, state, stale())) : grid(
        card('Daily readings', { w: 12 }, tiles(tile(num(d.ready?.value), 'readiness · est. /100'), tile(hm(d.sleep), 'sleep · h:mm'), tile(num(d.hrv), 'HRV · ms'), tile(num(d.rhr), 'resting · bpm'), tile(num(d.bbNow), 'Body Battery')),
          actions(button('Check in', () => journal(iso)))),
        card('Sessions', { w: 6 }, mine.length ? el('ul', { class: 'list' }, mine.map(a => sessionRow(a))) : nothing('No recorded activity on this day.')), nightCard(d, { w: 6 }),
        curves(iso), movement(iso)),
    };
  }],

  strength: ['Strength', () => {
    const sessions = data.activities.filter(a => a.sport === 'strength' && inSpan(a)), best = {};
    for (const a of sessions) for (const e of a.exercises) {
      if (e.max && !(best[e.name]?.max >= e.max)) best[e.name] = { ...e, id: a.id, date: a.date };
    }
    const lifts = Object.values(best).sort((a, b) => b.max - a.max);
    const reps = l => l.category==='MANUAL'?Promise.resolve(l.reps/l.sets):detail('view=activity&id=' + l.id).then(v => Math.max(...v.sets.filter(s => s.category === l.category && Math.abs((s.kg || 0) - l.max) < .6).map(s => s.reps || 0)));
    const when = `in the last ${RANGES.find(r => r[0] === state.range)[1].replace('1 ', '')}`, volume = perDay(a => a.sport === 'strength' ? sum(a.exercises.map(e => e.volume)) : 0);
    const second = el('span', {}, `Heaviest ${when}.`);
    if (lifts[0]) reps(lifts[0]).then(n => { if (n > 0) second.textContent = n === 1 ? 'For a single.' : `For ${n} reps.`; }, () => {});
    return {
      eyebrow: 'Strength', controls: [ranges(),button('Log exercise',()=>log(data.today,'strength')),button('Start workout',()=>gym(data),'btn primary')],
      title: lifts[0] ? [`${lifts[0].name} ${num(lifts[0].max, 1)} kg.`, second] : sessions.length ? [`${sessions.length} strength sessions.`, 'No weights logged.'] : ['No strength work', when + '.'],
      body: grid(
        anatomy(data,state,person),progression(sessions,state,reps,later),
        card('Top lifts', { w: 4 }, lifts.length ? el('ul', { class: 'list' }, lifts.slice(0, 5).map(l => {
          const note = el('span', {}, `${num(l.max, 1)} kg, ${short(l.date)}`);
          reps(l).then(n => { if (n > 0) note.textContent = `${num(l.max, 1)} kg × ${n}, ${short(l.date)}`; }, () => {});
          return el('li', { class: 'pair' }, el('b', {}, l.name), note);
        })) : nothing('Log weights on your watch during a strength activity and your best lifts appear here.')),
        card('Volume lifted', { w: 4, pill: weekly() }, totals('Volume', volume, unit('kg'), { tick: v => v >= 1000 ? num(v / 1000, 1) + ' t' : num(v), none: 'No weights logged in this period.' })),
        card('Sessions', { w: 4 }, sessions.length ? el('ul', { class: 'list scroll' }, sessions.map(a => sessionRow(a))) : nothing('Strength activities from your watch show up here.'))),
    };
  }],

  workouts: ['Workouts', () => {
    const inRange = data.activities.filter(inSpan), sports = [...new Set(inRange.map(a => a.sport))], shown = inRange.filter(a => state.sport === 'all' || a.sport === state.sport);
    if (!shown.some(a => a.id === state.activity)) state.activity = (shown.find(a => a.sport === 'run') ?? shown[0])?.id;
    const a = shown.find(x => x.id === state.activity), names = { all: 'All sports', run: 'Running', ride: 'Cycling', strength: 'Strength', swim: 'Swimming', walk: 'Walking', other: 'Other' };
    const controls = [el('div', { class: 'group' }, el('select', { 'aria-label': 'Sport', onchange: e => { state.sport = e.target.value; draw(); } }, ['all', ...sports].map(s => el('option', { value: s, selected: s === state.sport }, names[s])))), ranges()];
    if (!a) return { eyebrow: 'Workouts', controls, title: ['No activities', 'in this period.'], body: grid(card('Activities', { w: 12 }, nothing('Record something on your watch, sync it, then refresh this page.'))) };
    controls.unshift(el('select',{'aria-label':'Session',onchange:e=>{state.activity=shown[e.target.selectedIndex].id;draw();}},shown.map(x=>el('option',{selected:x===a},short(x.date)+' · '+x.name))));
    if(a.manual) return {eyebrow:'Manual entry',controls,title:[a.name],body:grid(card('Session',{w:12},big(ms(a.seconds),'duration'),fine(a.sport==='run'?a.km+' km · '+ms(1000/a.speed)+'/km':a.exercises.map(e=>e.name+' · '+e.sets+' sets').join(', ')),link('Edit manual log','#settings')))};
    const info = detail('view=activity&id=' + a.id), foot = ['run', 'walk'].includes(a.sport), km = a.meters / 1000;
    const second = el('span', {}, `${ms(a.seconds)} on ${full(a.date)}.`);
    if (foot) info.then(v => {
      const p = v.splits.filter(s => s.km === 1).map(s => s.pace);
      if (p.length > 2) second.textContent = p.every((x, i) => !i || x < p[i - 1]) ? 'Each one faster.' : `Fastest at kilometer ${p.indexOf(Math.min(...p)) + 1}.`;
    }, () => {});
    const stats = foot ? [tile(num(km, 1), 'km'), tile(a.speed ? ms(1000 / a.speed) : '–', 'per km'), tile(num(a.cadence), 'steps a minute')]
      : [tile(ms(a.seconds), 'moving time'), a.meters ? tile(num(km, 1), 'km') : tile(num(a.kcal), 'kcal'), a.power ? tile(num(a.power), 'watts') : tile(num(a.hr), 'average bpm')];
    const whole = Math.round(km - .15), plan = [...matches(book.sessions, data.activities)].find(([, x]) => x === a)?.[0], session = book.sessions.find(s => s.id === plan);
    const sportZones = ['Running', 'Cycling'][['run', 'ride'].indexOf(a.sport)], zones = data.zones.find(z => z.sport === sportZones) ?? data.zones.find(z => z.sport === 'Default') ?? data.zones[0];
    return {
      eyebrow: 'Workouts', controls,
      title: [foot && km >= 1 ? `${WORDS[whole] ?? whole} kilometer${whole === 1 ? '' : 's'}.` : `${a.name}.`, second],
      body: grid(
        card(a.name, { w: 5, pill: short(a.date) }, tiles(stats), foot ? [person({ running: true, cadence: a.cadence || 165 }, { role: 'img', 'aria-label': `Figure running at ${num(a.cadence || 165)} steps a minute` }), el('div', { class: 'ground' })]
          : person({ levels: Object.fromEntries(a.exercises.flatMap(e => [...e.secondary.map(m => [m, .45]), ...e.primary.map(m => [m, 1])])) })),
        a.sport === 'strength' ? cardLater(info, 'Set by set', { w: 4 }, v => v.sets.length ? el('ul', { class: 'list scroll' }, v.sets.map((s, i) => el('li', { class: 'row' }, el('span', {}, `Set ${i + 1}`), el('span', {}, s.category === 'UNKNOWN' ? 'Unnamed' : cap(s.category.toLowerCase().replaceAll('_', ' '))), el('span', {}, s.reps ? `${s.kg ? num(s.kg, 1) + ' kg × ' : ''}${s.reps}` : s.seconds ? ms(s.seconds) : '–')))) : nothing('This activity has no recorded sets.'))
          : cardLater(info, 'Pace by kilometer', { w: 4, pill: ms(a.seconds) }, v => {
            if (!foot || !v.splits.length) return nothing(foot ? 'The original file has no distance data for splits.' : 'Splits are shown for runs and walks.');
            const slow = Math.max(...v.splits.map(s => s.pace)), quick = Math.min(...v.splits.map(s => s.pace));
            const node = el('div', { class: 'splits', style: v.splits.length > 9 ? 'max-height:330px;overflow:auto' : '' }, v.splits.map((s, i) => el('div', { class: s.pace === quick ? 'split best' : 'split', title: s.hr ? `${s.hr} bpm` : null }, el('span', {}, s.km === 1 ? i + 1 : num(s.km, 1)), el('div', { style: `width:${62 + 38 * (slow === quick ? 1 : (slow - s.pace) / (slow - quick))}%` }, ms(s.pace)))));
            node.rows = { head: ['Kilometer', 'Pace', 'Heart rate'], rows: v.splits.map((s, i) => [s.km === 1 ? String(i + 1) : `last ${s.km}`, ms(s.pace), s.hr ? `${s.hr} bpm` : '–']) };
            return node;
          }),
        cardLater(info, 'Heart rate', { w: 3, pill: a.hr ? `Average ${num(a.hr)}` : null }, v => lines({ series: [{ name: 'Heart rate', values: v.hr.map(p => p[1]) }], x: v.hr.map(p => p[0]), labels: v.hr.map(p => ms(p[0])), fmt: unit('bpm'), tick: num, height: 230, none: 'No heart rate was recorded.' })),
        card('Recent sessions', { w: 4, pill: `${shown.length} in ${RANGES.find(r => r[0] === state.range)[1]}` }, el('ul', { class: 'list scroll' }, shown.map(x => sessionRow(x, y => { state.activity = y.id; draw(); })))),
        a.sport === 'strength' ? null : cardLater(info, 'Route', { w: 3 }, v => v.route.length > 1 ? route(v.route) : nothing('No GPS in this activity.')),
        a.sport === 'strength' ? null : cardLater(info, 'Elevation', { w: 5, pill: a.climb ? `${num(a.climb)} m climbed` : null }, v => lines({ series: [{ name: 'Elevation', values: v.elevation.map(p => p[1]) }], x: v.elevation.map(p => p[0]), labels: v.elevation.map(p => num(p[0] / 1000, 1) + ' km'), fmt: unit('m'), tick: num, height: 170, none: 'No elevation in this activity.' })),
        card('Effort', { w: a.sport === 'strength' ? 8 : 7 }, tiles(tile(num(a.load), 'training load'), tile(num(a.aerobic, 1), 'aerobic effect'), tile(num(a.anaerobic, 1), 'anaerobic effect'), tile(num(a.hrMax), 'highest bpm'), tile(num(a.kcal), 'kcal'), a.stride ? tile(num(a.stride / 100, 2), 'm stride') : null), session && plannedActual(session, a) ? fine(plannedActual(session, a) + '.') : null, fine('Training load is estimated from heart rate and time. The effects are Garmin’s, from 0 to 5.')),
        a.sport === 'strength' || !zones?.floors.every(Boolean) ? null : cardLater(info, 'Time in heart rate zones', { w: 5 }, v => {
          const time = zoneTime(v.hr, zones.floors), total = sum(time);
          if (!total) return nothing('No heart rate was recorded.');
          const easy = Math.round(sum(time.slice(0, 3)) / total * 100), meant = session && ['Easy run', 'Long run'].includes(session.type);
          return [bars(['Below zone 1', 'Zone 1 · Warm up', 'Zone 2 · Easy', 'Zone 3 · Aerobic', 'Zone 4 · Threshold', 'Zone 5 · Maximum'].map((label, i) => ({ label, value: time[i], text: ms(time[i]) })), { label: '122px', max: total, head: ['Zone', 'Time'] }),
            fine(`${easy}% at zone 2 or below.` + (meant ? easy >= 70 ? ' Planned as easy, and it was.' : ' Planned as easy, but much of it was harder.' : ''))];
        })),
    };
  }],

  recovery: ['Recovery', () => {
    const d = data.days.findLast(x => x.sleep || x.hrv) ?? dayOf(data.today), week = data.days.slice(-7), avg = mean(week.map(x => x.sleep)), hrv = buckets('hrv', mean, 100);
    const wide = key => buckets(key, mean, 100).values, info = detail('view=day&date=' + d.date);
    return {
      eyebrow: 'Recovery', controls: [ranges()], title: [sleepWords(d.score), d.ready ? `Est. readiness is ${d.ready.value}.` : 'No readiness yet.'],
      body: grid(card('Morning check-in',{w:12,pill:full(data.today)},
        fine(book.journal.find(j=>j.date===data.today)?.feeling||'How do you feel compared with your watch readings?'),
        actions(button('Check in',()=>journal(data.today)),link('Review notes','#journal')),
        d.date!==data.today?fine('Latest available night · '+full(d.date)):null),readyCard(d, { w: 3, h: 2, pill: 'Estimate' }), nightCard(d, { w: 5 }),
        card('Sleep, seven nights', { w: 4, pill: avg ? `Average ${hm(avg)}` : null }, columns({ name: 'Sleep', values: week.map(x => x.sleep ? x.sleep / 3600 : null), labels: week.map(x => weekday(x.date)), titles: week.map(x => full(x.date)), fmt: v => hm(v * 3600), tick: v => num(v, 1), goal: d.need ? { value: d.need / 60, name: `Need ${hm(d.need * 60)}` } : null })),
        card('Heart rate variability', { w: 5, pill: d.hrvStatus }, d.hrv ? big(num(d.hrv), `ms, usual is ${d.hrvLow ?? '–'} to ${d.hrvHigh ?? '–'}`) : null, lines({ series: [{ name: 'HRV', values: hrv.values }], ...hrv, band: wide('hrvLow').map((v, i) => [v, wide('hrvHigh')[i]]), fmt: unit('ms'), tick: num, height: 170, none: 'Your watch has not reported overnight HRV in this period.' }), fine('The shaded band is your usual range.')),
        card('Resting heart rate', { w: 4 }, d.rhr ? big(num(d.rhr), `bpm, usual is ${num(d.usualRhr)}`) : null, trend('Resting heart rate', 'rhr', unit('bpm'), { height: 170 })),
        cardLater(info, 'HRV through the night', { w: 4 }, v => lines({ series: [{ name: 'HRV', values: v.hrv.map(p => p[1]) }], labels: v.hrv.map(p => p[0]), fmt: unit('ms'), tick: num, none: 'No overnight readings for this night.' })),
        card('Sleep score', { w: 4 }, trend('Sleep score', 'score', num)),
        card('Sleep length', { w: 4 }, trend('Sleep', x => x.sleep ? x.sleep / 3600 : null, v => hm(v * 3600))),
        card('Stress', { w: 4 }, trend('Average stress', 'stress', num, { zero: true })),
        card('Body Battery peak', { w: 4 }, trend('Highest Body Battery', 'bbMax', num, { zero: true })),
        data.cycle ? card('Cycle', { w: 4 }, tiles(tile(`Day ${data.cycle.dayInCycle}`, 'of this cycle'), tile(num(data.cycle.daysUntilNextPhase), 'days to next phase'), tile(num(data.cycle.predictedCycleLength), 'days predicted'))) : null,
        card('Overnight', { w: 4 }, tiles(tile(num(d.sleepHr), 'average bpm'), tile(num(d.breath), 'breaths a minute'), tile(num(d.sleepSpo2 ?? d.spo2), 'blood oxygen %'), tile(num(d.sleepStress), 'stress asleep'), tile(hm(d.nap), 'nap'))),
        curves(data.today), feelingCard()),
    };
  }],

  body: ['Body', () => {
    const w = latest('weight'), f = latest('fat'), v = latest('vo2') ?? latest('vo2Bike'), first = span().find(d => d.weight), age = data.age, change = w && first ? w.weight - first.weight : null;
    const gaps = key => { const rows = span().filter(d => d[key] != null); return { series: [{ name: key, values: rows.map(d => d[key]) }], x: rows.map(d => at(d.date) / 864e5), labels: rows.map(d => short(d.date)), titles: rows.map(d => full(d.date)) }; };
    const line = (name, key, fmt, none, room) => { const g = gaps(key); g.series[0].name = name; return lines({ ...g, fmt, tick: x => num(x, 1), none, room }); };
    const parts = { vigorousDaysAvg: ['Vigorous days a week', 1], vigorousMinutesAvg: ['Vigorous minutes a week', 0], rhr: ['Resting heart rate', 0], bmi: ['BMI', 1], bodyFat: ['Body fat %', 1] };
    return {
      eyebrow: 'Body', controls: [ranges()],
      title: ['Body composition'],
      body: grid(scanCards(data,state,person),card('VO2 max', { w: 6 }, line('VO2 max', latest('vo2') ? 'vo2' : 'vo2Bike', x => num(x, 1), 'Garmin estimates this from outdoor runs or rides with heart rate.')),
        card('Fitness age', { w: 6 }, age?.fitnessAge ? [big(num(age.fitnessAge, 1), `years, you are ${age.chronologicalAge}`), el('ul', { class: 'list' }, Object.entries(age.components ?? {}).filter(([, c]) => c?.value != null).map(([k, c]) => el('li', { class: 'row' }, el('span', {}, (parts[k] ?? [cap(k.replace(/([A-Z])/g, ' $1').toLowerCase())])[0]), el('span', {}), el('span', {}, num(c.value, parts[k]?.[1] ?? 1) + (c.targetValue != null ? `, target ${num(c.targetValue, 1)}` : ''))))), age.achievableFitnessAge ? fine(`Reaching the targets would bring it to ${num(age.achievableFitnessAge, 1)}.`) : null] : nothing('Garmin has not calculated a fitness age for you yet.')),
        card('Weight', { w: 6, pill: change != null && w !== first ? `${change > 0 ? '+' : ''}${num(change, 1)} kg` : null }, line('Weight', 'weight', unit('kg', 1), 'Log your weight in Garmin Connect or use a Garmin scale to see it here.')),
        card('Body fat', { w: 6, pill: f ? `${num(f.fat, 1)}%` : null }, line('Body fat', 'fat', x => num(x, 1) + '%', 'This comes from a smart scale linked to Garmin Connect.', 3)),
        data.zones[0] ? card('Heart rate zones', { w: 6, pill: data.zones[0].max ? `Max ${data.zones[0].max}` : null }, el('ul', { class: 'list' }, ['Warm up', 'Easy', 'Aerobic', 'Threshold', 'Maximum'].map((n, i) => { const [lo, hi] = [data.zones[0].floors[i], data.zones[0].floors[i + 1]]; return el('li', { class: 'row' }, el('span', {}, `Zone ${i + 1}`), el('span', {}, n), el('span', {}, hi ? `${lo} to ${hi - 1} bpm` : `${lo} bpm and up`)); }))) : null,
        card('Composition', { w: 6 }, w ? tiles(tile(num(latest('muscle')?.muscle, 1), 'kg muscle'), tile(num(latest('bmi')?.bmi, 1), 'BMI'), tile(num(latest('bodyWater')?.bodyWater, 1), 'body water %')) : nothing('No scale measurements in the past year.'))),
    };
  }],

  fuel: ['Fuel', () => {
    const log = detail('view=fuel'), today = data.days.at(-1), week = data.days.slice(-7), out = data.days.slice(-29, -1), waterDay = latest('water');
    const eaten = out.some(d => d.eaten), avg = mean(out.map(d => d.kcal));
    const second = el('span', {}, today.water ? `${num(today.water / 1000, 1)} liters of water today.` : 'No water logged today.');
    return {
      eyebrow: 'Fuel', controls: [], title: [avg ? `You burn about ${num(Math.round(avg / 10) * 10)} kcal a day.` : 'Food and water.', second],
      body: grid(later(log,v=>nutrition(data,v)),cardLater(log, 'Garmin food log', { w: 4 }, v => {
        const d = v.days.at(-1), e = d.eaten, g = d.goal;
        return !e?.calories ? nothing('Log food in Garmin Connect to see calories, protein, carbs and fat here.') : [ring(g?.calories ? Math.min(100, Math.round(e.calories / g.calories * 100)) : null, '% of goal'), big(num(e.calories), `kcal of ${num(g?.calories)}`),
          tiles(['protein', 'carbs', 'fat'].map(k => tile(`${num(e[k])} g`, g?.[k] ? `${k} of ${num(g[k])}` : k, g?.[k] ? e[k] / g[k] : null)))];
      }),
        card('Calories burned' + (eaten ? ' and eaten' : ''), { w: 8, pill: 'Last 28 days' }, lines({ series: [{ name: 'Burned', values: out.map(d => d.kcal ?? null) }, ...(eaten ? [{ name: 'Eaten', values: out.map(d => d.eaten ?? null) }] : [])], labels: out.map(d => short(d.date)), titles: out.map(d => full(d.date)), fmt: unit('kcal'), tick: num })),
        card('Water', { w: 4 }, columns({ name: 'Water', values: week.map(d => d.water ? d.water / 1000 : null), labels: week.map(d => weekday(d.date)), titles: week.map(d => full(d.date)), fmt: unit('L', 1), tick: v => num(v, 1), goal: waterDay?.waterGoal ? { value: waterDay.waterGoal / 1000, name: `Goal ${num(waterDay.waterGoal / 1000, 1)} L` } : null, none: 'Log water in Garmin Connect to see it here.' })),
        cardLater(log, 'Protein, seven days', { w: 4 }, v => columns({ name: 'Protein', values: v.days.map(d => d.eaten?.protein ?? null), labels: v.days.map(d => weekday(d.date)), titles: v.days.map(d => full(d.date)), fmt: unit('g'), tick: num, goal: v.days.at(-1).goal?.protein ? { value: v.days.at(-1).goal.protein, name: `Goal ${num(v.days.at(-1).goal.protein)} g` } : null, none: 'No food logged in the past week.' })),
        cardLater(log, 'Meals today', { w: 12 }, v => { const m = v.days.at(-1).meals.filter(x => x.calories); return m.length ? el('ul', { class: 'list' }, m.map(x => el('li', { class: 'row' }, el('span', { style: 'min-width:84px' }, x.name), el('span', {}, x.foods.join(', ')), el('span', {}, `${num(x.calories)} kcal`)))) : nothing('No meals logged today.'); })),
    };
  }],

  trends: ['Trends', () => {
    const loadOf = perDay(a => a.load), timeOf = perDay(a => a.seconds / 3600), distOf = perDay(a => a.sport === 'run' ? a.meters / 1000 : 0), loads = data.days.map(loadOf), n = data.days.length;
    const roll = (i, k) => i + 1 - k >= begin() ? sum(loads.slice(i + 1 - k, i + 1)) / k * 7 : null, from = n - span().length;
    const recent = loads.map((_, i) => roll(i, 7)).slice(from), usual = loads.map((_, i) => roll(i, 28)).slice(from), ratio = usual.at(-1) ? recent.at(-1) / usual.at(-1) : null;
    const now = span(), before = data.days.slice(Math.max(begin(), n - 2 * state.range), Math.max(begin(), n - state.range)), canCompare = before.length >= 7;
    const compare = [['Sleep', d => d.sleep, hm], ['Sleep score', d => d.score, v => num(v)], ['HRV', d => d.hrv, unit('ms')], ['Resting heart rate', d => d.rhr, unit('bpm', 1)], ['Stress', d => d.stress, v => num(v)], ['Steps', d => d.steps, v => num(v)], ['Training a day', timeOf, v => hm(v * 3600)]];
    // Compare the morning after against everything else, over the whole year.
    const pairs = data.days.map((d, i) => ({ d, prev: data.days[i - 1], load: loads[i - 1] })).slice(1), hard = hardLoad(loads);
    let compared = 0;
    const effect = (name, test, get, fmt) => {
      const [a, b] = [true, false].map(side => pairs.filter(p => test(p) === side && get(p) != null).map(get));
      if (a.length < 10 || b.length < 10) return null;
      compared++;
      return differs(a, b) ? el('li', { class: 'row' }, el('span', { style: 'flex:2' }, name), el('span', {}), el('span', {}, `${fmt(mean(a))} (n=${a.length}), otherwise ${fmt(mean(b))} (n=${b.length})`)) : null;
    };
    const effects = [effect('HRV after 7:30 or more of sleep', p => p.d.sleep ? p.d.sleep >= 27000 : null, p => p.d.hrv, unit('ms', 1)), effect('HRV the night after a hard session', p => p.load >= hard, p => p.d.hrv, unit('ms', 1)),
      effect('Resting heart rate the day after a hard session', p => p.load >= hard, p => p.d.rhr, unit('bpm', 1)), effect('Sleep score after 10,000 steps', p => p.prev.steps ? p.prev.steps >= 10000 : null, p => p.d.score, v => num(v, 1))].filter(Boolean);
    return {
      eyebrow: 'Trends', controls: [ranges()],
      title: ratio == null ? ['Your numbers,', 'over time.'] : [ratio > 1.3 ? 'Training is ramping up.' : ratio < .8 ? 'Training is easing off.' : 'Training is steady.', `This week is ${Math.round(ratio * 100)}% of usual.`],
      body: grid(recap(data,state),movement(data.today),
        card('Training load', { w: 7 }, lines({ series: [{ name: 'Past 7 days', values: recent }, { name: 'Weekly average over 28 days', values: usual }], labels: now.map(d => short(d.date)), titles: now.map(d => full(d.date)), fmt: v => num(v), height: 220, zero: true, none: 'This needs activities with heart rate.' }), fine('Estimated from heart rate and time. Well above the 28-day line means a sharp increase.')),
        card('Compared with before', { w: 5, pill: canCompare ? `Previous ${before.length} days` : null }, canCompare ? comparison(compare,before,now) : nothing('There is not enough history before this period yet. Pick a shorter one.')),
        card('Training hours', { w: 4, pill: weekly() }, totals('Training', timeOf, v => hm(v * 3600))), card('Running distance', { w: 4, pill: weekly() }, totals('Running', distOf, unit('km', 1), { none: 'No runs in this period.' })),
        card('Steps', { w: 4, pill: state.range > 31 ? 'Daily average' : null }, (b => columns({ name: 'Steps', ...b, fmt: v => num(v), tick: v => num(v) }))(buckets('steps', mean))),
        card('What goes together', { w: 8, pill: 'Past year' }, effects.length ? el('ul', { class: 'list effects' }, effects) : nothing(compared ? 'No clear patterns. The differences so far are no larger than your normal day-to-day variation.' : 'This fills in after a few weeks of sleep, HRV and training data.'), fine('Averages from your own days, shown only when the difference is clear. They show what happens together, not what causes it.')),
        card('Intensity minutes', { w: 4, pill: weekly() }, totals('Intensity minutes', d => (d.moderate || 0) + 2 * (d.vigorous || 0), v => num(v)))),
    };
  }],

};

// ---------- drawing ----------
const main = document.querySelector('main'), nav = document.querySelector('nav');
PATHS.settings='M4 6h16M4 12h16M4 18h16';
const groups=[
  ['home','Today','home',['home']],
  ['training','Training','workouts',['training','strength','workouts','planner','calendar','races']],
  ['recovery','Recovery','recovery',['recovery','journal']],
  ['trends','Trends','trends',['trends']],
  ['body','Body','body',['body','fuel']],
  ['settings','More','settings',['settings','coach']],
];
const navItem=([key,name,shape])=>el('a',{href:'#'+key,'aria-label':name},icon(shape),el('span',{},name));
nav.append(el('div',{class:'brand'},icon('recovery'),el('span',{},'Wellness')),...groups.map(navItem),
  button('⇤',()=>{document.body.classList.toggle('collapsed');},'collapse'));
nav.lastChild.setAttribute('aria-label','Toggle sidebar');
nav.firstElementChild.nextSibling.addEventListener('click',()=>{state.day=null;if(page==='home')draw();});
const go = name => { if (location.hash === '#' + name) draw(); else location.hash = name; };

function draw() {
  if (!data) return;
  const next = Object.hasOwn(pages,location.hash.slice(1)) ? location.hash.slice(1) : 'home', moved = next !== page, focus = document.activeElement, spot = main.contains(focus) ? [...main.querySelectorAll('button, select')].indexOf(focus) : -1;
  const lists = moved ? [] : [...main.querySelectorAll('.scroll')].map(l => l.scrollTop);
  page = next; drawing++; hideTip(); cleanup.forEach(f => f()); cleanup = [];
  const group=groups.find(g=>g[3].includes(page));
  const tabs=group[3].length>1?el('div',{class:'tabs'},group[3].map(k=>el('a',{href:'#'+k,'aria-current':k===page?'page':null},pages[k][0]))):'';
  nav.querySelectorAll('a').forEach(a => a.hash === '#' + group[0] ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const { eyebrow, title, controls, body } = pages[page][1](), problems = Object.entries(Object.groupBy(Object.entries(data.problems), p => p[1]));
  document.title = `${pages[page][0]} | Personal wellness`;
  main.replaceChildren(el('header', { class: page === 'home' ? 'hero' : null }, el('div', {}, el('p', {}, eyebrow), el('h1', {}, title.map(t => typeof t === 'string' ? el('span', {}, t) : t))),
    el('div', { class: 'controls' }, data.demo ? el('span', { class: 'pill' }, 'Sample data') : null, badge, controls, el('div', { class: 'group' }, el('button', { 'aria-label': 'Get the latest from Garmin', title: 'Get the latest from Garmin', onclick: () => start(true) }, icon('refresh'))))),
    tabs, problems.length ? el('div', { class: 'note', role: 'status' }, problems.map(([why, what]) => el('p', {}, `${what.map(p => p[0]).join(', ')} ${why}`))) : '', body);
  if (moved) { scrollTo(0, 0); main.focus({ preventScroll: true }); }
  else { main.querySelectorAll('button, select')[spot]?.focus({ preventScroll: true }); main.querySelectorAll('.scroll').forEach((l, i) => { l.scrollTop = lists[i] ?? 0; }); }
}

// ---------- live updates ----------
// Garmin only has new data after the watch syncs, so ask for the sync time each minute and reload when it changes.
const badge = el('span', { class: 'live', role: 'status' });
let mark, synced, loadedAt = 0, timer, checking = false;
function showBadge(problem) {
  const minutes = synced ? Math.max(0, Math.round((Date.now() - new Date(synced)) / 60000)) : null;
  const text = problem ? 'Reconnecting…' : minutes == null ? 'Waiting for a sync' : minutes < 2 ? 'Synced just now' : minutes < 60 ? `Synced ${minutes} min ago` : minutes < 1440 ? `Synced ${Math.round(minutes / 60)} h ago` : `Synced ${short(new Date(synced).toLocaleDateString('sv'))}`;
  badge.classList.toggle('old', !!problem || minutes == null || minutes > 180);
  badge.title = problem ?? (minutes > 180 ? 'Open Garmin Connect on your phone to sync your watch. This page then updates by itself.' : 'New data appears here within a minute of a sync.');
  if (badge.textContent !== text) badge.textContent = text; // unchanged text is not announced again
}
async function pulse() {
  const p = await api('view=pulse');
  synced = p.synced;
  // Answers the server saved before the sync are out of date. The extra minute lets Garmin finish processing it.
  if (synced) since = Math.max(since, new Date(synced) / 1000 + 60);
  return p.mark;
}
async function check() {
  clearTimeout(timer);
  if (document.hidden || !data || checking) return;
  if(document.querySelector('dialog[open]') || document.activeElement.matches('input,textarea')) {timer=setTimeout(check,60000);return;}
  checking = true;
  let wait = 60000;
  try {
    if (await sync()) { data.activities = activities({ activities: raw }, book); draw(); }
    const now = await pulse(), changed = now !== mark;
    if (changed || Date.now() - loadedAt > 600000) { if (changed) since = Date.now() / 1000 + clockGap; await update(); }
    mark = now;
    showBadge();
  } catch (e) {
    showBadge(e.message); wait = 180000;
  }
  checking = false;
  timer = setTimeout(check, wait);
}
/** Swaps in new data without moving the page, closing tables or flashing "Loading". */
async function update() {
  const next = await api('view=overview'), again = [...details.keys()].filter(k => k === 'view=fuel' || k === 'view=day&date=' + next.today);
  const recent = await Promise.allSettled(again.map(api));
  raw=next.activities;next.activities=activities(next,book);next.chat=data.chat;data = next; loadedAt = Date.now();
  for (const k of details.keys()) if (!k.startsWith('view=activity')) details.delete(k);
  again.forEach((k, i) => { if (recent[i].status === 'fulfilled') details.set(k, Promise.resolve(recent[i].value)); });
  const y = scrollY, buttons = () => [...main.querySelectorAll('button, select')], spot = buttons().indexOf(document.activeElement), open = [...main.querySelectorAll('.flip[aria-pressed=true]')].map(b => b.getAttribute('aria-label'));
  draw();
  await new Promise(r => setTimeout(r));
  main.querySelectorAll('.flip').forEach(b => { if (open.includes(b.getAttribute('aria-label'))) b.click(); });
  buttons()[spot]?.focus({ preventScroll: true }); // again, for panels that fill in just after the redraw
  scrollTo(0, y);
}
document.addEventListener('visibilitychange', check);
addEventListener('online', check);

async function start(fresh) {
  if (data) main.classList.add('busy');
  else main.replaceChildren(el('div', { class: 'state' }, el('h1', {}, 'Getting your year from Garmin.'), el('p', {}, 'The first time takes up to a minute. After that, only recent days are fetched again.')));
  try {
    if (fresh) since = Date.now() / 1000 + clockGap;
    mark = await pulse().catch(() => {});
    const next=await api('view=overview');
    await loadBook(next.demo,()=>{data.activities=activities({activities:raw},book);draw();});
    raw=next.activities;next.activities=activities(next,book);data=next;
    clockGap = data.now - Date.now() / 1000; loadedAt = Date.now();
    details.clear(); page = null; draw(); showBadge();
    clearTimeout(timer); timer = setTimeout(check, 60000);
  } catch (e) {
    console.error(e);
    main.replaceChildren(el('div', { class: 'state', role: 'alert' }, el('h1', {}, 'Your data did not load.'), el('p', {}, e.message), el('button', { class: 'solid', onclick: () => start(true) }, 'Try again')));
  } finally { main.classList.remove('busy'); }
}
addEventListener('hashchange', draw);
start();
