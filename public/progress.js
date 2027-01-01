import {el,lines,columns} from './charts.js';
import {short,shift,num,ms,cap,sum,mean,unit,card,tile,tiles,big,fine,nothing,grid} from './ui.js';
import {book,button,actions,link,refresh,remove,scanEditor,uploader,download} from './workspace.js';
import {measurements,regions} from './evolt.js';
import {muscles,daysBetween,summary} from './training.js';
import {select,row,fold,log} from './planner.js';

const change=(a,b,u='')=>a==null||b==null?'—':(a>b?'+':'')+num(a-b,2)+u;
const line=(name,records,fmt=String)=>lines({series:[{name,values:records.map(r=>r.value)}],labels:records.map(r=>short(r.date)),titles:records.map(r=>r.date),fmt,tick:v=>num(v,2),height:180});
function table(head,rows) {
  return el('div',{class:'table',tabindex:0},el('table',{},el('thead',{},el('tr',{},head.map(t=>el('th',{},t)))),el('tbody',{},rows.map(r=>el('tr',{},r.map(v=>el('td',{},v)))))));
}
export function scanCards(data,state,person) {
  const scans=book.scans, first=scans[0], fields=Object.keys(measurements);
  const pick=scans.find(s=>s.time===state.scanTime)||first;
  const prior=scans.filter(s=>s.time<pick.time), prev=prior.find(s=>s.time===state.prevTime)||prior[0];
  const upload=card('Evolt 360',{w:5,pill:first?scans.length+' saved':'No scans'},uploader(),
    first?row('Latest · '+first.time.replace('T',' '),daysBetween(first.time.slice(0,10),data.today)>=28?'Consider a repeat under similar conditions before exercise.':'Comparison window · '+short(shift(first.time.slice(0,10),28))+' – '+short(shift(first.time.slice(0,10),42))+'. Repeat under similar conditions.'):nothing('Add a report to begin your muscle and body fat history.'),
    first?actions(button('Export CSV',()=>download('evolt.csv',[['Scan time',...Object.values(measurements)],...scans.map(s=>[s.time,...fields.map(k=>s[k])])].map(r=>r.join(',')).join('\r\n'),'text/csv'))):null);
  if (!first) return [upload,card('What gets saved',{w:7},fine('Review dates, measurements and regional values before saving. Reference ranges and supplements do not change your goals. Your Garmin scale history stays separate.'))];
  const metric=state.scanMetric||'muscle';
  const history=[...scans].reverse().filter(s=>s[metric]!=null).map(s=>({date:s.time.slice(0,10),value:s[metric]}));
  return [upload,card('Scan comparison',{w:7},actions(select('Scan',scans.map(s=>s.time),pick.time,v=>{state.scanTime=v;refresh();}),
    prev&&select('Compare with',prior.map(s=>s.time),prev.time,v=>{state.prevTime=v;refresh();})),
    tiles(['weight','muscle','pct','waist'].filter(k=>pick[k]!=null).map(k=>tile(num(pick[k],2),measurements[k]+(prev?' · '+change(pick[k],prev[k]):'')))),
    fine([pick.source,pick.units==='lb'?'Converted from lb':'',pick.conditions].filter(Boolean).join(' · ')),
    actions(button('Edit scan',()=>scanEditor(pick)),button('Delete scan',()=>remove('scans',pick)))),
    card('Measurements',{w:6},table(['Metric','Selected','Prior','Change'],fields.filter(k=>pick[k]!=null).map(k=>[measurements[k],pick[k],prev?.[k]??'—',change(pick[k],prev?.[k])])),
      fine('Nutrition ranges are report suggestions only. Changes in body fat % are percentage points.')),
    card('Scan history',{w:6},select('Measurement',fields.map(k=>measurements[k]),measurements[metric],v=>{state.scanMetric=fields.find(k=>measurements[k]===v);refresh();}),line(measurements[metric],history),
      fine('Compare similar hydration, time of day and exercise conditions. One reading cannot establish a trend.')),
    anatomy(data,state,person,true,pick)];
}

export function anatomy(data,state,person,body=false,scan=book.scans[0]) {
  const mode=body?'Evolt':state.mapMode||'Sets',regional=mode==='Evolt', key=regional?'region':'muscle';
  const keys=regional?Object.keys(regions):muscles, label=k=>regional?regions[k]:cap(k);
  const selected=state[key],pick=k=>{if(keys.includes(k)){state[key]=k;refresh();}};
  const sessions=data.activities.filter(a=>a.sport==='strength' && a.date>shift(data.today,-state.range) && a.date<=data.today);
  const details=Object.fromEntries(keys.map(k=>{
    const rows=sessions.flatMap(s=>s.exercises.map(e=>({...e,date:s.date,count:e.primary.includes(k)?e.sets:e.secondary.includes(k)?e.sets/2:0}))).filter(e=>e.count);
    const sets=sum(rows.map(e=>e.count)), age=rows.length?daysBetween(rows[0].date,data.today):null;
    const value=regional?scan?.[k]:mode==='Sets'?sets:age==null?0:1/(1+age);
    return [k,{rows,value,text:regional?(value==null?'—':value+' kg'):mode==='Sets'?num(sets,1)+' sets':age==null?'—':age+'d ago'}];
  }));
  const max=Math.max(1,...keys.map(k=>details[k].value||0));
  const levels=Object.fromEntries(keys.map(k=>[k,(details[k].value||0)/max]));
  const controls=actions(!body&&select('Map mode',['Sets','Last trained','Evolt'],mode,v=>{state.mapMode=v;state.region=state.muscle=null;refresh();}),
    select('View',['Both','Front','Back','Side'],state.view||'Both',v=>{state.view=v;refresh();}),
    selected&&button('Clear',()=>{state[key]=null;refresh();}));
  const unnamed=sum(sessions.flatMap(s=>s.exercises).filter(e=>!e.primary.length).map(e=>e.sets));
  const desc=regional?'Estimated regional lean mass in kg.':mode==='Sets'?'Primary sets + half of assisting sets.'+(unnamed?' '+unnamed+' unnamed sets excluded.':''):'Brighter regions trained more recently.';
  const detail=selected?row(label(selected)+' · '+details[selected].text,regional?'Regional fat · '+num(scan?.[selected+'Fat'],2)+' kg':
    [...new Set(details[selected].rows.map(e=>e.name))].join(', ')||'No matching sets in this period.'):null;
  return card('Body map',{w:body?12:6,pill:regional?(scan?.time.slice(0,10)||'Evolt'):state.range+' days'},controls,
    regional&&!scan?link('Import a scan','#body'):el('div',{class:'map'},person({levels,regional,selected,view:state.view,pick},{'aria-label':'Select a region using the list or model.'}),
    el('div',{class:'map-list'},keys.map(k=>button([el('span',{},label(k)),el('b',{},details[k].text)],()=>pick(k),'region'+(selected===k?' chosen':''))))),
    detail,fine(desc+' Select a region for details. '+(selected?'Gold highlights your selection.':'Blue to gold · low to high.')));
}
export function progression(sessions,state,reps,later) {
  const lifts=sessions.flatMap(a=>a.exercises.map(e=>({...e,id:a.id,date:a.date}))).filter(e=>e.max);
  if(!lifts.length)return card('Lift progression',{w:6},nothing('Log an exercise with a load to start your history.'));
  const names=[...new Set(lifts.map(l=>l.name))], name=names.includes(state.lift)?state.lift:names[0], records=lifts.filter(l=>l.name===name);
  const best=records.reduce((a,b)=>a.max>=b.max?a:b);
  return card('Lift progression',{w:6,pill:'Best '+num(best.max,1)+' kg'},
    select('Exercise',names,name,v=>{state.lift=v;refresh();}),
    line(name,[...records].reverse().map(l=>({date:l.date,value:l.max})),unit('kg',1)),
    table(['Date','Max kg','Sets','Total reps'],records.map(l=>[short(l.date),l.max,l.sets,l.reps])),
    later(reps(best),n=>fine(n>0&&n<=10?`Best set · ${best.max} kg × ${n}. Estimated 1RM ${num(n===1?best.max:best.max*(1+n/30),1)} kg (Epley).`:'Estimate needs a matched set of 1–10 reps.')),
    fine('If two sessions feel controlled with reps left, try one more rep or the smallest available increase. Reduce accessories if recovery suffers.'));
}
export function running(data,state,ranges,open) {
  const runs=data.activities.filter(a=>a.sport==='run' && a.meters>0 && a.seconds>0 && a.date<=data.today);
  const filtered=runs.filter(a=>a.date>shift(data.today,-state.range)), stat=summary(data.activities,shift(data.today,1-state.range),data.today);
  const weekly=Array.from({length:Math.ceil(state.range/7)},(_,i)=>{
    const date=shift(data.today,-7*i);
    return {date, ...summary(runs,shift(date,-6),date)};
  }).reverse();
  const pr=[1,5,10,21.0975,42.195].map(k=>{
    const best=runs.filter(r=>r.meters>=k*1000 && r.meters<=k*1030).sort((a,b)=>a.seconds-b.seconds)[0];
    return [num(k,2)+' km',best?ms(best.seconds):'—',best?short(best.date):'—'];
  });
  const target=Number(state.target||21.0975), recent=filtered.filter(r=>r.meters>=target*500&&r.meters<=target*1500);
  const estimates=recent.map(r=>r.seconds*Math.pow(target*1000/r.meters,1.06));
  return {eyebrow:'Training / Running',title:[num(stat.km,1)+' km across '+stat.runs+' runs'],controls:[ranges(),button('Log run',()=>log(data.today,'run'),'btn primary')],
    body:grid(card('Weekly distance',{w:8,pill:'7 days ending'},columns({name:'Kilometres',values:weekly.map(w=>w.km),labels:weekly.map(w=>short(w.date)),fmt:unit('km',1),tick:num}),fine('Includes full 7-day blocks. Longest run in selected period · '+stat.longest+' km')),
    card('Distance records',{w:4},table(['Distance','Time','Date'],pr),fine('Fastest whole sessions in available history within 3% over distance. No split records.')),
    card('Runs',{w:7},table(['Date','Km','Pace /km','BPM','Cadence'],filtered.map(r=>[button(short(r.date),()=>open(r)),num(r.meters/1000,2),ms(r.seconds*1000/r.meters),r.hr||'—',r.cadence||'—']))),
    card('Finish estimate',{w:5},select('Target km',['5','10','21.0975','42.195'],String(target),v=>{state.target=v;refresh();}),
      estimates.length>=2?big(ms(Math.min(...estimates))+' – '+ms(Math.max(...estimates)),''):nothing('Needs two runs between half and 1.5× the target distance.'),
      fine('Riegel projections from recorded times. Effort, terrain and endurance vary. This spread cannot establish readiness.')),
    card('Longest run by week',{w:6},line('Longest run',weekly.map(w=>({...w,value:w.longest})),unit('km',1))),
    card('Manual entries',{w:6},manualLogs()))};
}
export function manualLogs(){
  return book.logs.length?book.logs.map(l=>row(l.name+' · '+short(l.date),l.sport==='run'?l.km+' km':`${l.sets} × ${l.reps} · ${l.kg} kg`,button('Edit',()=>log(l.date,l.sport,l)),button('Delete',()=>remove('logs',l)))):fine('No additional workouts logged.');
}

export function comparison(rows,before,now) {
  return table(['Metric','Previous','Current','Change'],rows.map(([name,get,fmt])=>{
    const a=mean(before.map(get)),b=mean(now.map(get)),time=['Sleep','Training a day'].includes(name);
    const diff=a==null||b==null?'—':time?change(Math.round(b*(name==='Sleep'?1/60:60)),Math.round(a*(name==='Sleep'?1/60:60)),' min'):(b>a?'+':'')+num(b-a,Math.abs(b)>=100?0:1);
    return [name,a==null?'—':fmt(a),b==null?'—':fmt(b),diff];
  }));
}
