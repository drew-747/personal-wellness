import { validateScan } from './evolt.js';

export const daysBetween = (a,b) => Math.round((Date.parse(b)-Date.parse(a))/86400000);
export const shift = (date,n) => new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);
export const monday = date => shift(date,-((new Date(date).getUTCDay()+6)%7));
export function periodBounds(today,period,offset=0) {
  if (period==='Week') {
    const from=shift(monday(today),7*offset);
    return {from,to:offset?shift(from,6):today};
  }
  const year=period==='Year', start=new Date(today.slice(0,year?4:7)+(year?'-01-01':'-01'));
  const boundary=n=>new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+n*(year?12:1),1)).toISOString().slice(0,10);
  return {from:boundary(offset),to:offset?shift(boundary(offset+1),-1):today};
}
export const sports = ['Easy run','Long run','Upper body','Lower body','Full body','Rest','Other'];
export const kind = type => type.endsWith('run')?'run':type.endsWith('body')?'strength':type.toLowerCase();
export const emptyState = () => ({profile:{},scans:[],sessions:[],logs:[],journal:[],races:[],decisions:[]});
export const raceList = [
  {name:'PSE Bull Run',date:'2027-01-24',city:'Makati',distances:[3,5,10,21]},
  {name:'ArmyNavy Run',date:'2027-02-07',city:'Makati',distances:[5,10,21]},
  {name:'Tokyo Marathon',date:'2027-03-07',city:'Tokyo',distances:[42.195],start:'09:10',cutoff:'7 hours',url:'https://www.marathon.tokyo/en/about/outline/'},
  {name:'Ayala Philippine Marathon',date:'2027-04-04',city:'Makati',distances:[5,10,21,42.195],url:'https://raceroster.com/events/2027/167164/ayala-philippine-marathon-2027'},
].map(r=>({url:'https://runrio.com/race-calendar/',checked:'2027-01-01',...r}));
export const muscles=['chest','back','shoulders','biceps','triceps','forearms','core','quads','hamstrings','glutes','calves'];
const dateOK=d=>typeof d==='string' && /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && shift(d,0)===d;
export function validate(state) {
  const fail=()=>{throw Error('Missing or invalid record. Check the dates, fields and units.')};
  if (!state?.profile || typeof state.profile!=='object' || Array.isArray(state.profile)) fail();
  if (state.profile.name!=null && typeof state.profile.name!=='string') fail();
  const keys=Object.keys(emptyState());
  if (Object.keys(state).some(k=>!keys.includes(k))) fail();
  for (const key of keys) {
    if (key==='profile') continue;
    const rows=state[key];
    if (!Array.isArray(rows) || new Set(rows.map(r=>r?.id)).size!==rows.length) fail();
    if (key==='journal' && new Set(rows.map(r=>r?.date)).size!==rows.length) fail();
    for (const r of rows) {
      if (!r || Array.isArray(r) || typeof r.id!=='string' || !r.id || (key!=='scans' && !dateOK(r.date))) fail();
      if (key==='sessions' && (!sports.includes(r.type) || !['Auto','Planned','Done','Skipped'].includes(r.status))) fail();
      if (key==='journal' && r.weight!=null && (!Number.isFinite(r.weight) || r.weight<1 || r.weight>650)) fail();
      if (key==='logs' || key==='races') {
        if (typeof r.name!=='string' || !r.name.trim()) fail();
        if (key==='races' || r.sport==='run') {
          if (!Number.isFinite(r.km) || r.km<=0 || r.km>1000) fail();
        }
      }
      if (key==='races' && r.url!=null && (typeof r.url!=='string' ||
          r.url && (!/^https:\/\//.test(r.url) || !URL.canParse(r.url)))) fail();
      if (key==='logs') {
        if (!['run','strength'].includes(r.sport) || !Number.isFinite(r.minutes) || r.minutes<=0) fail();
        if (r.sport==='strength' && (!Number.isInteger(r.sets) || !Number.isInteger(r.reps) || !Number.isFinite(r.kg) ||
          r.sets<1 || r.reps<1 || r.kg<0 || !muscles.includes(r.muscle))) fail();
      }
      if (key==='scans') {
        validateScan(r);
        if (rows.some(s=>s!==r && (r.time===s.time || r.hash && r.hash===s.hash))) throw Error('This scan already exists. Edit its saved entry instead.');
      }
    }
  }
  for (const r of [state.profile,...Object.keys(emptyState()).filter(k=>k!=='profile').flatMap(k=>state[k])]) {
    if (Object.values(r).some(v=>v!=null && !['number','boolean','string'].includes(typeof v) || typeof v==='number' && !Number.isFinite(v))) fail();
  }
  state.scans.sort((a,b)=>b.time.localeCompare(a.time));
  state.sessions.sort((a,b)=>a.date.localeCompare(b.date));
  state.races.sort((a,b)=>a.date.localeCompare(b.date));
  return state;
}

export function activities(data,book) {
  const list=[...data.activities];
  for (const l of book.logs) {
    const lift = l.sport==='strength', seconds=l.minutes*60;
    const exercise={name:l.name,category:'MANUAL',primary:[l.muscle],secondary:[],sets:l.sets,reps:l.reps*l.sets,max:l.kg,volume:l.kg*l.reps*l.sets};
    const session=lift && list.find(a=>a.date===l.date && a.sport==='strength');
    if (session) {
      list[list.indexOf(session)]={...session,exercises:[...session.exercises,exercise]};
    } else list.push({...l,manual:true,time:'',seconds,meters:lift?0:l.km*1000,speed:lift?null:l.km*1000/seconds,exercises:lift?[exercise]:[]});
  }
  return list.sort((a,b)=>b.date.localeCompare(a.date));
}
export function summary(acts,from,to) {
  const rows=acts.filter(a=>a.date>=from && a.date<=to);
  const runs=rows.filter(a=>a.sport==='run'), gym=rows.filter(a=>a.sport==='strength');
  return {runs:runs.length,km:+(runs.reduce((s,r)=>s+r.meters,0)/1000).toFixed(1),
    longest:+(Math.max(0,...runs.map(r=>r.meters))/1000).toFixed(1),gym:gym.length,
    sets:gym.flatMap(a=>a.exercises).reduce((n,e)=>n+e.sets,0)};
}
export function matches(sessions,acts) {
  const used=new Set(), done=new Map();
  // Reserve recorded workouts for explicit completions before automatic matches.
  for (const s of sessions.toSorted((a,b)=>Number(b.status==='Done')-Number(a.status==='Done'))) {
    if (s.status==='Done') done.set(s.id,true);
    if (s.status==='Done' || s.status==='Auto') {
      const a=acts.find(a=>a.date===s.date && a.sport===kind(s.type) && !used.has(a.id));
      if (a) {used.add(a.id); done.set(s.id,a);}
    }
  }
  return done;
}
export function weightReview(journal,today) {
  const averages=[-13,-6].map(n=>{
    const start=shift(today,n), end=shift(start,6);
    const rows=journal.filter(j=>j.date>=start && j.date<=end && j.weight>0);
    return rows.length>=3?rows.reduce((sum,j)=>sum+j.weight,0)/rows.length:null;
  });
  if (averages.includes(null)) return 'Log morning weight in Journal on at least three days each week to compare two weekly averages.';
  const [before,now]=averages;
  return `Average morning weight moved from ${before.toFixed(1)} to ${now.toFixed(1)} kg over two weeks. `+
    (Math.abs(now-before)<.3?'If lifts are improving and recovery feels good, keep your routine and reassess next week.':
      'Compare waist measurements, food logs, lifts and run recovery before adjusting calories.');
}
export function guidance(book,acts,today,stale,morning) {
  const {sessions,journal,races,scans}=book;
  const done=matches(sessions,acts);
  const plan=sessions.filter(s=>s.status!=='Skipped' && !done.has(s.id) && s.type!=='Rest');
  const next=plan.find(s=>s.date>=today);
  const check=journal.find(j=>j.date===today);
  const month=summary(acts,shift(today,-27),today), pair=summary(acts,shift(today,-1),today);
  const race=races.find(r=>r.date>=today && r.status==='Registered');
  const rule=(title,why,alternative,session,action='planner')=>({title,why,alternative,session,action});
  if (check?.feeling==='Pain or illness') return rule('Pause training today','You reported pain or illness. A watch score cannot clear you to train.','Rest and seek professional assessment for persistent or severe symptoms.',null,'journal');
  const shortSleep=morning?.date===today && morning.sleep && morning.need && morning.sleep<60*morning.need;
  if (check?.feeling==='Very tired' || check?.feeling==='Sore') return rule('Keep today light','You logged '+check.feeling.toLowerCase()+' today.'+(shortSleep?' Your sleep was also below Garmin’s estimate of your need.':''),'Rest or choose an easy walk if comfortable. Recheck tomorrow.',next?.date===today?next:null);
  if (stale && race && race.km>=42 && daysBetween(today,race.date)<=112)
    return rule('Check your running history',`${race.name} is ${daysBetween(today,race.date)} days away. Garmin is out of date. The last 28 days show ${month.runs} runs and ${month.km} km.`,'Sync your watch or add missing runs before increasing distance.',null,'training');
  if (stale) return rule('Check your last sync','Garmin readings are missing or out of date. Verify recent sessions before adjusting effort.','Open Garmin Connect, or add a missing workout.',null,'training');
  if (!check && shortSleep && morning.hrv && morning.hrv< morning.hrvLow)
    return rule('Check in before training','Sleep was below your estimated need and HRV was below your usual range.','Record energy and soreness. Leave room for rest if you feel unwell.',null,'journal');
  const conflict=plan.find(s=>s.date>=today && s.date<=shift(today,6) && ['Lower body','Full body'].includes(s.type) &&
    plan.some(t=>t.type==='Long run' && Math.abs(daysBetween(s.date,t.date))<=1));
  if (conflict) return rule('Separate legs and your long run','The plan puts a lower-body session and long run within one day of each other.','Move the lift or switch to upper body. Keep your rest day.',conflict);
  if (pair.runs>=2 && pair.km>=month.km*.5) return rule('Space out your next runs',`${pair.km} of ${month.km} km in the last 28 days came in two days.`,'Choose recovery today. Check your legs tomorrow.',next?.date===today?next:null);
  if (race && race.km>=42 && daysBetween(today,race.date)<=112 && (month.runs<8 || month.km<80))
    return rule('Review your marathon distance',`${month.runs} runs · ${month.km} km in 28 days. Verify missing runs and discuss preparation with a coach.`,'Ask the organizer about shorter options. Avoid trying to catch up.',null,'races');
  const missed=plan.findLast(s=>s.date<today && s.date>=shift(today,-6));
  if (missed) return rule('Review a missed session',missed.type+' on '+missed.date+' has no matching log.','Correct the record, move it or skip it. Avoid stacking workouts.',missed);
  if (scans[1] && scans[0].muscle<scans[1].muscle) return rule('Compare scan conditions','Estimated muscle mass is lower on your last scan. Check hydration, timing and lift history.','Wait for comparable measurements before changing food targets.',null,'body');
  if (sessions.some(s=>s.type==='Rest' && s.date===today && s.status!=='Skipped')) return rule('Protect your rest day','You scheduled recovery for today.','Log how you feel and review tomorrow’s plan.',null,'journal');
  if (next) return rule(next.date===today?next.type+' today':'Next up · '+next.type, next.date+' · '+(next.note || 'On your calendar.'),'Check soreness and adjust if needed.',next);
  return rule('Plan your next week',`${month.runs} runs and ${month.gym} gym sessions in 28 days. Pick days you can repeat.`,'Schedule easy runs apart and keep a day for recovery.');
}
