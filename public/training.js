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
export const sports = ['Easy run','Long run','Tempo run','Intervals','Race pace run','Upper body','Lower body','Full body','Rest','Other'];
export const kind = type => type==='Intervals'||type.endsWith('run')?'run':type.endsWith('body')?'strength':type.toLowerCase();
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
      if (key==='sessions' && (!sports.includes(r.type) || !['Auto','Planned','Done','Skipped'].includes(r.status) ||
        r.km!=null && (!Number.isFinite(r.km) || r.km<=0 || r.km>1000) || r.pace && !/^\d{1,2}:[0-5]\d$/.test(r.pace))) fail();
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
  if (race && race.km>=42 && daysBetween(today,race.date)<=112 && (month.runs<8 || month.km<80) &&
      !sessions.some(s=>s.plan===race.id && s.date>=today)) // building the plan already showed this warning
    return rule('Review your marathon distance',`${month.runs} runs · ${month.km} km in 28 days. Verify missing runs and discuss preparation with a coach.`,'Ask the organizer about shorter options. Avoid trying to catch up.',null,'races');
  const missed=plan.findLast(s=>s.date<today && s.date>=shift(today,-6));
  if (missed) return rule('Review a missed session',missed.type+' on '+missed.date+' has no matching log.','Correct the record, move it or skip it. Avoid stacking workouts.',missed);
  if (scans[1] && scans[0].muscle<scans[1].muscle) return rule('Compare scan conditions','Estimated muscle mass is lower on your last scan. Check hydration, timing and lift history.','Wait for comparable measurements before changing food targets.',null,'body');
  if (sessions.some(s=>s.type==='Rest' && s.date===today && s.status!=='Skipped')) return rule('Protect your rest day','You scheduled recovery for today.','Log how you feel and review tomorrow’s plan.',null,'journal');
  if (next) return rule(next.date===today?next.type+' today':'Next up · '+next.type,
    [next.date,next.km&&next.km+' km',next.pace&&next.pace+' /km',next.note||'On your calendar.'].filter(Boolean).join(' · '),'Check soreness and adjust if needed.',next,
    next.date===today&&kind(next.type)==='strength'?'gym':'planner');
  return rule('Plan your next week',`${month.runs} runs and ${month.gym} gym sessions in 28 days. Pick days you can repeat.`,'Schedule easy runs apart and keep a day for recovery.');
}

export const pace = s => {s=Math.round(s);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
/** What was run against what was planned, or '' when there is nothing to compare. */
export function plannedActual(s,a) {
  if (!a?.meters || !a.seconds || kind(s.type)!=='run' || !(s.km||s.pace)) return '';
  const part=(km,p)=>[km&&km+' km',p&&p+' /km'].filter(Boolean).join(' at ');
  return 'Planned '+part(s.km,s.pace)+' · ran '+part(+(a.meters/1000).toFixed(1),pace(a.seconds*1000/a.meters))+
    (['Tempo run','Intervals','Race pace run'].includes(s.type)?' on average, including warm-up and recoveries':'');
}
/** Seconds below zone 1, then in zones 1 to 5, from [[second, bpm]]. */
export function zoneTime(hr,floors) {
  const out=[0,0,0,0,0,0];
  for (let i=1;i<hr.length;i++) out[floors.filter(f=>hr[i-1][1]>=f).length]+=hr[i][0]-hr[i-1][0];
  return out;
}

// ---------- patterns ----------
const average=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
/** The load above which a day counts as hard: the top third of your training days. */
export const hardLoad = loads => {const on=loads.filter(Boolean).sort((a,b)=>a-b);return on[Math.floor(on.length*.66)]??Infinity;};
/** True when two averages differ by more than day-to-day variation explains (two standard errors). */
export function differs(a,b) {
  const error=xs=>{const m=average(xs);return xs.reduce((n,x)=>n+(x-m)**2,0)/(xs.length-1)/xs.length;};
  return Math.abs(average(a)-average(b))>2*Math.sqrt(error(a)+error(b));
}
/** Watch data on days you felt fine and days you felt sore or tired. Illness is left out. */
export function checkins(journal,days,acts) {
  const loads=new Map(), dates=new Map(days.map(d=>[d.date,d]));
  for (const a of acts) loads.set(a.date,(loads.get(a.date)||0)+(a.load||0));
  const hard=hardLoad([...loads.values()]), fresh=[], tired=[];
  for (const j of journal) {
    const group={Good:fresh,Okay:fresh,Sore:tired,'Very tired':tired}[j.feeling], day=dates.get(j.date);
    if (!group || !day) continue;
    const before=[-1,-2].map(n=>loads.get(shift(j.date,n))||0);
    group.push({...day,before:before[0]+before[1],pair:before.every(l=>l>=hard)});
  }
  return {fresh,tired};
}

// ---------- race plan ----------
export const weekdays=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const dow=date=>(new Date(date).getUTCDay()+6)%7;
const apart=(a,b)=>{const n=Math.abs(a-b);return Math.min(n,7-n);};
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
/** Target seconds per km, projected from your best run of the past 90 days. Null without one. */
export function paces(acts,today,km) {
  const runs=acts.filter(a=>a.sport==='run' && a.meters>=3000 && a.seconds>0 && a.date>shift(today,-90) && a.date<=today);
  if (!runs.length) return null;
  const at=k=>Math.min(...runs.map(r=>r.seconds*Math.pow(k*1000/r.meters,1.06)))/k, ten=at(10);
  return {'Easy run':ten*1.2,'Long run':ten*1.2,'Tempo run':ten*1.04,Intervals:ten*.96,'Race pace run':at(km)};
}
/** The weekdays you already train on, adjusted so legs stay away from the long run. */
export function planDefaults(acts,today) {
  const recent=acts.filter(a=>a.date>shift(today,-56) && a.date<=today), runs=recent.filter(a=>a.sport==='run');
  const usual=rows=>{const n=Array(7).fill(0);rows.forEach(a=>n[dow(a.date)]++);return rows.length?n.indexOf(Math.max(...n)):null;};
  const legs=a=>a.exercises.some(e=>e.primary.some(m=>['quads','hamstrings','glutes'].includes(m)));
  const lifts=recent.filter(a=>a.sport==='strength'), far=Math.max(0,...runs.map(a=>a.meters));
  const near=(day,ok)=>day==null?null:[0,1,-1,2,-2,3,-3].map(n=>(day+n+7)%7).find(ok);
  const long=usual(runs.filter(a=>a.meters>=far*.75))??6;
  const lower=near(usual(lifts.filter(legs)),d=>apart(d,long)>1);
  return {long,lower,upper:near(usual(lifts.filter(a=>!legs(a))),d=>d!==long && d!==lower)};
}
/** Upcoming sessions that came from a race plan and are not completed. */
export function planned(book,acts,today,race) {
  const done=matches(book.sessions,acts);
  return book.sessions.filter(s=>s.plan && (!race || s.plan===race) && s.date>=today && !done.has(s.id));
}
const notes={'Easy run':'Conversational effort','Long run':'Conversational effort. Practice race fueling.',
  'Tempo run':'10 min easy, then comfortably hard at the target pace, then 5 min easy.',Intervals:'10 min easy, then 6 × 2 min at the target pace with 2 min easy between, then 5 min easy.',
  'Race pace run':'Run the middle half at the target pace and the rest easy.','Upper body':'Press, row, pulldown and arms','Lower body':'Squat, hinge and calves'};
/**
 * Works back from race day in seven-day blocks. Long runs grow by 1 to 2 km from your recent longest, every fourth
 * is lighter, and the last blocks taper. It never grows faster to fit the calendar: `short` says when time runs out.
 * choice: weekday numbers { long, upper, lower } (lifts may be null) and runs per week.
 */
export function racePlan(race,{long,upper,lower,runs},book,acts,today) {
  const left=daysBetween(today,race.date);
  if (left<7) throw Error('A plan needs at least a week before the race.');
  if (race.km>42.5) throw Error('Plans cover races up to a marathon.');
  if (long===upper || long===lower || upper!=null && upper===lower) throw Error('Pick a different day for the long run and each lifting day.');
  if (lower!=null && apart(long,lower)<2) throw Error('Keep lower body at least two days away from the long run.');
  const free=weekdays.map((_,i)=>i).filter(d=>![long,upper,lower].includes(d)), used=[long];
  const take=avoid=>{
    const space=d=>Math.min(...avoid.map(x=>apart(d,x))), day=free.reduce((a,b)=>space(b)>space(a)?b:a);
    free.splice(free.indexOf(day),1);used.push(day);return day;
  };
  const hard=take(lower==null?[long]:[long,lower]);
  for (let i=2;i<runs;i++) take(used);

  const recent=summary(acts,shift(today,-27),today), start=left>139?shift(race.date,-139):today;
  const cap=race.km>=42?32:race.km>=21?18:clamp(race.km*1.2,8,18), taper=race.km>=42?3:race.km>=21?2:1;
  const half=v=>Math.round(v*2)/2, target=paces(acts,today,race.km), blocks=[];
  let reach=clamp(recent.longest,3,cap), peak=0, n=0;
  for (let b=Math.floor(daysBetween(start,race.date)/7);b>=0;b--) {
    const first=shift(race.date,-7*b-6), longDay=shift(first,(long-dow(first)+7)%7);
    if (b<taper) {blocks[b]={km:peak*(b===2?.7:b===1?.55:.4),easy:recent.runs<8 && n<3};continue;}
    const light=n%4===3 && b>taper;
    if (n && !light) reach=Math.min(cap,reach+clamp(reach*.1,1,2));
    blocks[b]={km:light?reach*.7:reach,light,easy:recent.runs<8 && n<3};
    peak=Math.max(peak,blocks[b].km);
    if (longDay>=start) n++;
  }
  if (!peak) {peak=reach;blocks.forEach((b,i)=>{b.km=reach*(i?.7:.4);});} // the race is inside the taper already
  const taken=new Set(planned(book,acts,today,race.id).map(s=>s.id));
  const busy=new Set([...book.sessions.filter(s=>!taken.has(s.id)),...book.races.filter(r=>r.id!==race.id && r.status==='Registered'),...acts.filter(a=>a.date===today)].map(r=>r.date));
  const sessions=[], quality=race.km>=21?['Tempo run','Race pace run']:['Intervals','Tempo run'];
  let turn=0;
  for (let date=start;date<race.date;date=shift(date,1)) {
    const toGo=daysBetween(date,race.date), b=Math.floor(toGo/7), block=blocks[b], day=dow(date);
    if (busy.has(date) || toGo===1) continue;
    if (day===upper || day===lower) {
      if (b || day===upper && toGo>2) sessions.push({date,type:day===upper?'Upper body':'Lower body',minutes:b<taper?30:45,
        note:notes[day===upper?'Upper body':'Lower body']+(b<taper?'. Lighter than usual before the race.':''),status:'Auto',plan:race.id});
      continue;
    }
    if (!used.includes(day)) continue;
    const type=b && day===long?'Long run':b && day===hard && !block.light && !block.easy?quality[turn++%2]:'Easy run';
    const km=half(type==='Long run'?block.km:b?clamp(block.km*(type==='Easy run'?.45:.4),3,type==='Easy run'?10:12):clamp(block.km,3,5));
    sessions.push({date,type,km,minutes:target&&Math.round(km*target['Easy run']/60),pace:target?pace(target[type]):'',note:notes[type],status:'Auto',plan:race.id});
  }
  const weeks=blocks.map((_,b)=>{
    const rows=sessions.filter(s=>Math.floor(daysBetween(s.date,race.date)/7)===b);
    return {from:[start,shift(race.date,-7*b-6)].sort()[1],sessions:rows.length,km:rows.reduce((t,s)=>t+(s.km||0),0),long:Math.max(0,...rows.filter(s=>s.type==='Long run').map(s=>s.km))};
  }).reverse().filter(w=>w.sessions);
  const longest=Math.max(0,...weeks.map(w=>w.long));
  return {sessions,weeks,longest,short:longest<(race.km>=42?28:race.km*.7)};
}

// ---------- gym ----------
/**
 * The most recent sets of an exercise. `acts` is newest first. Garmin gives only totals and the heaviest weight, so its
 * sets are averages: repeating the heaviest weight for the average reps could be far more than was ever lifted.
 */
export function lastLift(acts,name) {
  const same=e=>e.name.toLowerCase()===name.toLowerCase() && e.sets>0, a=acts.find(a=>a.exercises.some(same));
  if (!a) return null;
  const rows=a.exercises.filter(same), usual=e=>e.category==='MANUAL'||!e.volume||!e.reps?e.max||0:Math.min(e.max||0,Math.round(e.volume/e.reps*2)/2);
  return {date:a.date,muscle:rows[0].primary[0],top:Math.max(...rows.map(e=>e.max||0)),average:rows.some(e=>e.category!=='MANUAL'),
    sets:rows.flatMap(e=>Array.from({length:Math.round(e.sets)},()=>({kg:usual(e),reps:Math.round(e.reps/e.sets)||null})))};
}
/** One log per run of equal sets, in the shape the manual log already uses. */
export function gymLogs({date,items},minutes) {
  return items.flatMap(({name,muscle,sets})=>{
    const out=[];
    for (const {kg,reps} of sets) {
      const top=out.at(-1);
      if (top?.kg===kg && top.reps===reps) top.sets++;
      else out.push({date,sport:'strength',name,muscle,minutes,kg,reps,sets:1});
    }
    return out;
  });
}
