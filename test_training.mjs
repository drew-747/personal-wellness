import test from 'node:test';
import assert from 'node:assert/strict';
import {extract,validateScan} from './public/evolt.js';
import {activities,emptyState,guidance,matches,periodBounds,summary,validate,weightReview} from './public/training.js';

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
