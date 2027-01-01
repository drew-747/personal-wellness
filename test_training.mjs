import test from 'node:test';
import assert from 'node:assert/strict';
import {extract,validateScan} from './public/evolt.js';
import {activities,checkins,daysBetween,differs,emptyState,guidance,gymLogs,lastLift,matches,periodBounds,planDefaults,planned,plannedActual,racePlan,shift,summary,validate,weightReview,zoneTime} from './public/training.js';

const word=(str,x,y)=>({str,transform:[1,0,0,1,x,842-y]});
const report=unit=>[
  word('SKELETAL MUSCLE MASS BODY COMPOSITION BWI',20,140),
  word('Example',164,66),word('15-12-2025 05:16',21,66),word('70 '+unit,164,103),
  word('56 / High',21,181),word('14 /',164,181),word('32',21,221),
  word('20%',164,341),word('reference',140,181),word('80 cm',355,513),
  word('3,2',23,463),word('0.6',138,463),word('120 g – 140 g',201,647),
];
const scan=extract(report('kg'),595,842);
test('Evolt columns separate values, ranges, regional mass and units',()=>{
  validateScan(scan);
  assert.equal(scan.reportName,'Example');
  assert.throws(()=>extract([...report('kg'),word('lb',62,221)],595,842),/Conflicting/);
  assert.deepEqual([scan.time,scan.weight,scan.lean,scan.muscle,scan.fat,scan.pct,scan.waist,scan.leftArm,scan.leftArmFat,scan.proteinMax],
    ['2025-12-15T05:16',70,56,32,14,20,80,3.2,.6,140]);
  const lb=extract(report('lb'),595,842);
  validateScan(lb);
  assert.deepEqual([lb.weight,lb.muscle,lb.pct,lb.waist],[31.75,14.51,20,80]);
  assert.throws(()=>extract(report('oz'),595,842),/unit/);
  assert.throws(()=>extract([],595,842),/manual/);
  for (const change of [{pct:23},{lean:56.4},{muscle:80},{time:'2025-02-31T05:16'},{time:'2999-01-01T00:00'}])
    assert.throws(()=>validateScan({...scan,...change}));
});

test('backups reject duplicate reports, wrong types and unsafe links',()=>{
  const first={...scan,id:'a',hash:'one'};
  const restore=second=>validate({...emptyState(),scans:[first,{...first,id:'b',...second}]});
  assert.throws(()=>restore({hash:'two'}),/already/);
  assert.throws(()=>restore({time:'2025-12-17T12:00'}),/already/);
  assert.equal(restore({hash:'two',time:'2025-12-17T12:00'}).scans[0].id,'b');
  const race={id:'r',date:'2027-04-04',name:'Race',km:10};
  for(const change of [{url:'javascript:alert(1)'},{url:42},{km:'10'},{date:'2027-02-29'}])
    assert.throws(()=>validate({...emptyState(),races:[{...race,...change}]}));
  assert.throws(()=>validate({...emptyState(),['__proto__']:{}}));
});

const date='2027-01-01';
const run={id:'run',date,sport:'run',meters:5000};
test('calendar intervals include both endpoints, including New Year and leap day',()=>{
  assert.deepEqual(periodBounds(date,'Week'),{from:'2026-12-28',to:date});
  assert.deepEqual(periodBounds(date,'Year'),{from:date,to:date});
  assert.deepEqual(periodBounds(date,'Year',-1),{from:'2026-01-01',to:'2026-12-31'});
  assert.deepEqual(periodBounds('2024-03-02','Month',-1),{from:'2024-02-01',to:'2024-02-29'});
  assert.equal(summary([run],date,date).km,5);
});

test('one recorded workout can satisfy one session, explicit completion first',()=>{
  const s={date,type:'Easy run'};
  const plan=['Auto','Done','Skipped','Planned'].map(status=>({...s,id:status,status}));
  assert.deepEqual([...matches(plan,[run]).keys()],['Done']);
  assert.deepEqual([...matches(plan,[run,{...run,id:'second'}]).keys()],['Done','Auto']);
  assert.deepEqual([...matches(plan,[]).keys()],['Done']);
});

test('manual lifts join a same-day gym visit without mutating Garmin records',()=>{
  const lift={id:'x',name:'Press',date:'2025-12-15',sport:'strength',muscle:'chest',minutes:45,sets:3,kg:20,reps:10};
  const data={activities:[{date:lift.date,sport:'strength',exercises:[]}]};
  const book=validate({...emptyState(),logs:[lift]});
  const all=activities(data,book);
  assert.equal(summary(all,lift.date,lift.date).sets,3);
  assert.equal(all[0].exercises[0].volume,600);
  assert.equal(data.activities[0].exercises.length,0);
  assert.equal(all.length,1);
  assert.throws(()=>validate({...book,logs:[{...lift,kg:null}]}));
});

test('symptoms override stale records and scheduling conflicts',()=>{
  const book=emptyState();
  book.sessions=[{date,id:'legs',type:'Lower body'},{date:'2027-01-02',id:'long',type:'Long run'}];
  assert.equal(guidance(book,[],date,false).session.id,'legs');
  book.races=[{date:'2027-04-04',status:'Registered',km:42.195,name:'Spring race'}];
  assert.match(guidance(book,[run],date,true).why,/93 days/);
  book.journal=[{date,feeling:'Pain or illness'}];
  assert.equal(guidance(book,[run],date,true).action,'journal');
});


test('weight reviews require repeated observations in each week',()=>{
  const rows=[20,21,22,27,28,29].map(n=>({date:'2026-12-'+n,weight:n<25?70:71}));
  assert.match(weightReview(rows,date),/70.0 to 71.0/);
  assert.match(weightReview(rows.slice(1),date),/Log morning/);
});

test('today’s watch readings prompt a check-in without assuming symptoms',()=>{
  const morning={date,sleep:20000,need:480,hrv:30,hrvLow:40};
  assert.equal(guidance(emptyState(),[],date,false,morning).action,'journal');
  assert.equal(guidance(emptyState(),[],date,false,{...morning,date:'2026-12-31'}).action,'planner');
});

const goal={id:'goal',name:'Race',date:'2027-04-04',km:42.195,status:'Registered'};
const days=(n,more)=>Array.from({length:n},(_,i)=>({id:'r'+i,date:shift(date,-3*i-1),sport:'run',meters:12000,seconds:4320,exercises:[],...more}));
const choice={long:6,upper:0,lower:2,runs:4};
test('a race plan builds gradually, rests, tapers and keeps legs away from long runs',()=>{
  const plan=racePlan(goal,choice,emptyState(),days(9),date), long=plan.sessions.filter(s=>s.type==='Long run');
  validate({...emptyState(),sessions:plan.sessions.map((s,i)=>({...s,id:String(i)})),races:[goal]});
  assert.equal(long[0].km,12);
  let best=long[0].km;
  for (const s of long) {assert.ok(s.km<=best+2,'no jump over 2 km');best=Math.max(best,s.km);}
  assert.ok(best<=32);
  assert.ok(long.some((s,i)=>i && s.km<long[i-1].km*.8 && daysBetween(s.date,goal.date)>28),'has a lighter week');
  assert.ok(long.at(-1).km<best*.6,'tapers');
  for (const s of plan.sessions) {
    assert.ok(s.date>=date && daysBetween(s.date,goal.date)>1);
    if (s.type==='Lower body') assert.ok(daysBetween(s.date,goal.date)>6 && long.every(l=>Math.abs(daysBetween(l.date,s.date))>1));
  }
  const perWeek=plan.sessions.filter(s=>s.date>='2027-01-11' && s.date<='2027-01-17');
  assert.equal(perWeek.length,6);
  assert.equal(new Set(perWeek.map(s=>s.date)).size,6);
});
test('a race plan never rushes, and says when there is too little time',()=>{
  const plan=racePlan(goal,choice,emptyState(),[],date);
  assert.equal(plan.short,true);
  assert.equal(plan.sessions.find(s=>s.type==='Long run').km,3);
  assert.equal(plan.sessions[0].pace,'');
  assert.equal(racePlan({...goal,km:10},choice,emptyState(),days(9),date).short,false);
  for (const left of [7,8,13,14,20,400]) for (const km of [5,10,21.1,42.195]) {
    const r=racePlan({...goal,km,date:shift(date,left)},choice,emptyState(),days(9),date);
    assert.ok(r.sessions.every(s=>s.date>=date && (!s.km||s.km>=2.5)) && r.sessions.length<=140,`${left} days, ${km} km`);
  }
  assert.throws(()=>racePlan({...goal,date:shift(date,3)},choice,emptyState(),[],date),/week/);
  assert.throws(()=>racePlan(goal,{...choice,lower:5},emptyState(),[],date),/two days/);
  assert.throws(()=>racePlan(goal,{...choice,lower:6},emptyState(),[],date),/different day/);
});
test('rebuilding a race plan replaces its own sessions and leaves yours alone',()=>{
  const mine={id:'mine',date:'2027-01-10',type:'Rest',status:'Auto'}, old={id:'old',date:'2027-01-17',type:'Long run',status:'Auto',plan:'goal'};
  const ran={id:'ran',date:shift(date,-1),type:'Easy run',status:'Auto',plan:'goal'};
  const book={...emptyState(),sessions:[mine,old,ran]}, plan=racePlan(goal,choice,book,days(9),date);
  assert.deepEqual(planned(book,days(9),date).map(s=>s.id),['old']);
  assert.ok(!plan.sessions.some(s=>s.date===mine.date));
  assert.ok(plan.sessions.some(s=>s.date===old.date));
});
test('plan defaults follow your usual days but separate legs from the long run',()=>{
  const lift=(d,m)=>({date:d,sport:'strength',exercises:[{primary:[m]}]});
  const acts=[...['2026-12-27','2026-12-20'].map(d=>({date:d,sport:'run',meters:12000,exercises:[]})),lift('2026-12-28','quads'),lift('2026-12-25','chest')];
  assert.deepEqual(planDefaults(acts,date),{long:6,lower:1,upper:4});
  assert.deepEqual(planDefaults([],date),{long:6,lower:null,upper:null});
});
test('run types, targets and planned against actual',()=>{
  const s={id:'a',date,type:'Intervals',status:'Auto',km:5,pace:'5:30'};
  assert.equal(matches([s],[run]).get('a'),run);
  assert.equal(plannedActual({...s,type:'Easy run'},{...run,seconds:1700}),'Planned 5 km at 5:30 /km · ran 5 km at 5:40 /km');
  assert.equal(plannedActual(s,true),'');
  for (const bad of [{pace:'5.30'},{pace:'5:75'},{km:0}]) assert.throws(()=>validate({...emptyState(),sessions:[{...s,...bad}]}));
});
test('a planned session leads the day once the marathon warning was shown',()=>{
  const today={id:'t',date,type:'Lower body',status:'Auto'}, book={...emptyState(),races:[goal],sessions:[today]};
  assert.equal(guidance(book,[run],date,false).action,'races');
  const r=guidance({...book,sessions:[{...today,plan:'goal'}]},[run],date,false);
  assert.deepEqual([r.title,r.action],['Lower body today','gym']);
});
test('zones, clear differences and check-ins',()=>{
  assert.deepEqual(zoneTime([[0,90],[10,100],[30,175],[60,175]],[95,114,133,152,171]),[10,20,0,0,0,30]);
  const around=(m,n=20)=>Array.from({length:n},(_,i)=>m+(i%5)-2);
  assert.equal(differs(around(60),around(59.8)),false);
  assert.equal(differs(around(60),around(50)),true);
  const acts=[-1,-2].map(n=>({date:shift(date,n),load:90})), book=[{date,feeling:'Sore'},{date:shift(date,-3),feeling:'Good'},{date:shift(date,-4),feeling:'Pain or illness'}];
  const {fresh,tired}=checkins(book,[{date,hrv:40},{date:shift(date,-3),hrv:60}],acts);
  assert.deepEqual([tired[0].before,tired[0].pair,fresh.length,fresh[0].pair],[180,true,1,false]);
});
test('gym sets become logs, and next time starts from them',()=>{
  const draft={date,items:[{name:'Press',muscle:'chest',sets:[{kg:60,reps:8},{kg:60,reps:8},{kg:65,reps:6}]},{name:'Plank',muscle:'core',sets:[]}]};
  const logs=gymLogs(draft,50).map((l,i)=>({...l,id:String(i)}));
  assert.deepEqual(logs.map(l=>[l.name,l.kg,l.sets,l.reps]),[['Press',60,2,8],['Press',65,1,6]]);
  const all=activities({activities:[]},validate({...emptyState(),logs}));
  assert.equal(all.length,1);
  assert.deepEqual(lastLift(all,'press'),{date,muscle:'chest',top:65,average:false,sets:draft.items[0].sets});
  const garmin=[{date,exercises:[{name:'Deadlift',category:'DEADLIFT',primary:['glutes'],sets:3,reps:11,max:135,volume:1265}]}];
  assert.deepEqual(lastLift(garmin,'Deadlift').sets[0],{kg:115,reps:4});
  assert.equal(lastLift(all,'Squat'),null);
});
test('chart axes do not magnify tiny changes',async()=>{
  globalThis.document={getElementById:()=>null};
  const {scale}=await import('./public/charts.js');
  const wide=({lo,hi})=>hi-lo;
  assert.ok(wide(scale([15.5,15.7],false,3))>=3);
  assert.ok(wide(scale([80,80]))>=4);
  assert.equal(scale([0,0]).lo,0);
  assert.equal(scale([10,11],true).lo,0);
});
