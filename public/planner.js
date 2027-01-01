import {el} from './charts.js';
import {at,short,full,weekday,shift,num,hm,card,grid,big,fine,nothing} from './ui.js';
import {book,refresh,save,upsert,put,button,actions,link,edit,ask,remove,options,notice} from './workspace.js';
import {daysBetween,monday,sports,muscles,matches,summary,raceList,weekdays,planDefaults,planned,plannedActual,racePlan} from './training.js';

export const row=(title,sub,...buttons)=>el('div',{class:'entry'},el('div',{},el('strong',{},title),sub?fine(sub):null),buttons.length?actions(buttons):null);
export const select=(label,choices,value,change)=>el('select',{'aria-label':label,onchange:e=>change(e.target.value)},options(choices,value));
export const fold=(title,...kids)=>el('details',{},el('summary',{},title),kids);
const day=['date','Date','date',true], positive={min:0.01},whole={min:1,step:1};
export function session(s) {
  edit(s.id?'Edit session':'Plan session',[day,['type','Workout',sports],['minutes','Minutes','number'],['km','Distance · km (runs)','number',false,positive],['pace','Target pace per km (runs)','text',false,{pattern:'[0-9]{1,2}:[0-5][0-9]',placeholder:'5:30',title:'Minutes and seconds, such as 5:30'}],['note','Details or exercises','textarea'],['status','Completion',['Auto','Planned','Done','Skipped']]],s,r=>save(state=>{
    if (s.id && s.date!==r.date) {
      r.original=s.original||s.date;
      upsert(state,'decisions',{date:r.date,title:r.type+' moved from '+s.date,choice:'Moved'});
    }
    upsert(state,'sessions',r);
  }),'Auto matches one workout of the same sport on the same date. Choose Planned to override a match.');
}
export function journal(date) {
  edit('Daily check-in',[['feeling','How are you feeling?',['Good','Okay','Sore','Very tired','Pain or illness']],['note','Training, sleep and recovery','textarea'],['fuel','Food, fluids and stomach comfort','textarea'],['weight','Morning weight · kg','number',false,{min:1,max:650}]],book.journal.find(j=>j.date===date)||{date},r=>put('journal',r),full(date));
}
export function log(date,sport,r={date,sport}) {
  const lift=sport==='strength';
  edit(lift?'Log an exercise':'Log a run',[[...day,{max:new Date().toLocaleDateString('sv')}],['name',lift?'Exercise':'Session','text',true],['minutes',lift?'Session minutes':'Duration · minutes','number',true,positive],
    ...lift?[['muscle','Primary muscle',muscles],['kg','Load · kg','number',true],['sets','Sets','number',true,whole],['reps','Reps per set','number',true,whole]]:[['km','Distance · km','number',true,positive],['effort','Effort',['Easy','Steady','Hard']]]],r,v=>put('logs',v),
    lift?'Added to the same day’s strength session. Only add missing exercises. Use the same session duration for each entry.':'Check for a Garmin duplicate after syncing. Remove the manual copy if it appears twice.');
}
export function race(r) {
  edit('Race details',[['name','Event name','text',true],day,['city','Location'],['km','Distance · km','number',true,positive],
    ['status','Status',['Interested','Registered','Completed','Passed']],['url','Organizer link · https','url'],['deadline','Registration closes','date'],
    ['fee','Entry fee and currency'],['start','Local start time','time'],['cutoff','Course cutoff'],['elevation','Elevation gain · m','number'],
    ['note','Kit collection, travel and race notes','textarea']],r,v=>put('races',v),'Saving a race only changes your calendar. Verify current entry details with the organizer.');
}
export function races(data,state) {
  const today=data.today, filter=state.distance||'Any distance',place=state.place||'All locations';
  const choices=raceList.filter(r=>r.date>=today && !book.races.some(x=>x.name===r.name && x.date===r.date));
  const all=[...book.races,...choices],locations=['All locations',...new Set(all.map(r=>r.city).filter(Boolean))];
  const shown=all.filter(r=>(place==='All locations'||r.city===place) && (filter==='Any distance'||(r.distances||[r.km]).includes(+filter)));
  const controls=[select('Distance',['Any distance',...new Set([3,5,10,21,42.195,...book.races.map(r=>r.km)].map(String))],filter,v=>{state.distance=v;refresh();}),
    select('Location',locations,place,v=>{state.place=v;refresh();}),button('Add race',()=>race({date:today}),'btn primary')];
  const goal=book.races.find(r=>r.date>=today && r.status==='Registered');
  const recent=summary(data.activities,shift(today,-27),today);
  function detail(r) {
    const until=daysBetween(today,r.date);
    const same=book.sessions.some(s=>s.date===r.date && s.status!=='Skipped') || book.races.some(x=>x.id!==r.id && x.date===r.date && x.status==='Registered');
    const km=r.km || (filter==='Any distance'?(r.distances.includes(5)?5:r.distances[0]):+filter);
    const reason=same?'Calendar conflict. Check your schedule.':goal && goal!==r && Math.abs(daysBetween(r.date,goal.date))<14?'Close to your registered race. Protect recovery.':
      !recent.runs?'Verify your recent runs before choosing a distance.':
      km>recent.longest*1.5?'Beyond your recent long run. Review preparation first.':`${km} km fits your recent distance range. Consider an easy rehearsal.`;
    return card(r.name,{w:6,pill:r.status||'Discover'},big(short(r.date),r.date.slice(0,4)+' · '+(r.city||'')),
      el('strong',{},(r.distances?.join(' / ')||r.km)+' km · '+(until<0?'Past event':until+' days left')),
      until>=0?fine(reason):null,
      r===goal?fold('Race preparation',
        fine(`Last 28 days · ${recent.runs} runs, ${recent.km} km total, ${recent.longest} km longest. Check for missing training.`),
        km>=42&&until<=112&&(recent.km<80||recent.runs<8)?fine('Review the full distance with a coach. Ask the organizer whether a shorter category is possible and when changes close. Avoid stacking missed runs.'):null,
        fine('Review your long-run recovery, practice familiar fueling and confirm the start time, cutoff and kit collection.'),
        actions(link('Review plan','#planner'),link('Check runs','#training'))):null, fine([r.deadline&&'Closes '+r.deadline,r.fee,r.start,r.cutoff&&'Cutoff '+r.cutoff,r.elevation&&r.elevation+' m gain',r.note].filter(Boolean).join(' · ')),
      r.checked?fine('Listed '+r.checked+' · verify availability and cutoffs.'):null,
      actions(r.url&&link('Organizer ↗',r.url),canPlan(r,today)&&button('Build plan',()=>buildPlan(r,data),'btn primary'),button(r.id?'Edit race':'Save race',()=>{const {distances,...base}=r;race({...base,km});}),r.id&&button('Delete',()=>remove('races',r))));
  }
  return {eyebrow:'Training / Races',title:[goal?daysBetween(today,goal.date)+' days to '+goal.name:'Your race calendar'],controls,
    body:grid(shown.map(detail),card('Discover more',{w:12},row('Philippines and international events','Curated dates are a snapshot. Add any race from the organizer’s listing.',link('RUNRIO ↗','https://runrio.com/race-calendar/'),link('World Athletics ↗','https://worldathletics.org/competition/calendar-results'))))};
}
export const canPlan=(r,today)=>r.id && ['Registered','Interested'].includes(r.status) && daysBetween(today,r.date)>=7 && r.km<=42.5;
export function buildPlan(r,data) {
  const d=planDefaults(data.activities,data.today), name=i=>i==null?'None':weekdays[i], day=v=>v==='None'?null:weekdays.indexOf(v);
  edit('Plan for '+r.name,[['long','Long run day',weekdays],['runs','Runs a week',['3','4']],['upper','Upper body day',['None',...weekdays]],['lower','Lower body day',['None',...weekdays]]],
    {long:name(d.long),runs:'3',upper:name(d.upper),lower:name(d.lower)},async v=>{
      const plan=racePlan(r,{long:day(v.long),upper:day(v.upper),lower:day(v.lower),runs:+v.runs},book,data.activities,data.today);
      if (!plan.sessions.length) throw Error('Every training day before the race already has an entry.');
      const old=planned(book,data.activities,data.today,r.id).length;
      ask('Review your race plan',[
        plan.short?`The longest run this reaches is ${plan.longest} km. That is short for a ${num(r.km,1)} km race, and the plan will not rush to fit more in. Talk to a coach or ask the organizer about a shorter distance.\n\n`:'',
        plan.weeks.map(w=>`${short(w.from)} · ${num(w.km,1)} km${w.long?' · long run '+w.long+' km':''} · ${w.sessions} session${w.sessions===1?'':'s'}`).join('\n'),
        `\n\nAdds ${plan.sessions.length} sessions on empty days.`,old?` Replaces ${old} upcoming sessions from the earlier plan, including any you edited.`:'',
        plan.sessions.some(s=>s.pace)?' Target paces are projected from your best run of the past 90 days. If those runs were all easy, the targets are too slow.':' No target paces, because there is no run of 3 km or more in the past 90 days.',
        ' General guidance, not medical advice. Stop if you feel pain.'].join(''),
        ()=>save(s=>{
          const gone=new Set(planned(s,data.activities,data.today,r.id).map(x=>x.id));
          s.sessions=s.sessions.filter(x=>!gone.has(x.id));
          plan.sessions.forEach(x=>upsert(s,'sessions',x));
        }),'Add to plan');
    },'Long runs grow by 1 to 2 km a week from your recent longest. Every fourth is lighter, and the last weeks taper. You see the whole plan before anything is saved.');
}
function draft(start,today) {
  const rows=[[0,'Upper body',40,'Press, row and pulldown'],[1,'Easy run',20,'Conversational effort or run/walk'],[2,'Lower body',35,'Squat, hinge and calves at familiar loads'],[3,'Rest',0,'Check soreness'],[4,'Upper body',40,'Incline press, row and arms'],[5,'Rest',0,'Recovery'],[6,'Easy run',30,'Finish comfortable']];
  const add=rows.map(([i,type,minutes,note])=>({date:shift(start,i),type,minutes,note,status:'Auto'}))
    .filter(r=>r.date>=today && ![...book.sessions,...book.races].some(x=>x.date===r.date));
  if (!add.length) return notice('No open days. Choose a future week.');
  ask('Review starter week',add.map(r=>`${weekday(r.date)} · ${r.type} ${r.minutes?r.minutes+' min':''}`).join('\n')+'\n\nOnly empty days will be filled. Adapt this starting template to your availability and recovery. This is not a marathon build.',
    ()=>save(s=>add.forEach(r=>upsert(s,'sessions',r))),'Add to plan');
}
export function weekStrip(data,state,start,compact=false) {
  const done=matches(book.sessions,data.activities);
  return el('div',{class:'weekstrip'},Array.from({length:7},(_,i)=>{
    const date=shift(start,i), sessions=book.sessions.filter(s=>s.date===date && s.status!=='Skipped');
    const race=book.races.find(r=>r.date===date),acts=data.activities.filter(a=>a.date===date);
    const hit=sessions.find(s=>done.has(s.id));
    const label=race?.name||(hit||sessions[0])?.type||acts[0]?.type||acts[0]?.name||'Open';
    const completed=hit||(!sessions.length&&acts.length);
    const dayButton=button([el('small',{},weekday(date)),el('b',{},date.slice(-2)),el('span',{},completed?'✓ '+label:label)],()=>{
      state.selected=date;state.week=start;state.month=date.slice(0,7);
      if(compact)location.hash='planner';else refresh();
    },'week-day'+(date===data.today?' today':'')+(date===state.selected && !compact?' chosen':'')+(completed?' complete':label==='Open'?' open':''));
    dayButton.setAttribute('aria-label',full(date)+' · '+(completed?'Completed · ':'')+label);
    return dayButton;
  }));
}
export function planner(data,state,openActivity,monthly=false) {
  const today=data.today, start=state.week||monday(today), month=state.month||today.slice(0,7);
  const active=state.selected||today, done=matches(book.sessions,data.activities);
  const date=monthly?(active.startsWith(month)?active:month+'-01'):(active>=start&&active<=shift(start,6)?active:start);
  const move=n=>{
    if(monthly){const d=at(month+'-01');d.setMonth(d.getMonth()+n);state.selected=d.toLocaleDateString('sv');}
    else state.selected=shift(start,n*7);
    state.week=monday(state.selected);state.month=state.selected.slice(0,7);refresh();
  };
  const controls=[actions(button('‹ Earlier',()=>move(-1)),button('Today',()=>{state.month=state.week=state.selected=null;refresh();}),button('Later ›',()=>move(1)))];
  const first=month+'-01',d=at(first), lead=(d.getDay()+6)%7, count=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();
  const agenda=book.sessions.filter(s=>s.date===date), other=book.races.filter(r=>r.date===date);
  const logbook=data.activities.filter(a=>a.date===date);
  const goal=book.races.find(r=>r.date>=today && r.status==='Registered'), fromPlan=planned(book,data.activities,today);
  const cells=()=>el('div',{class:'month'},'Mon Tue Wed Thu Fri Sat Sun'.split(' ').map(w=>el('b',{},w)),Array.from({length:lead},()=>el('div')),Array.from({length:count},(_,i)=>{
    const iso=shift(first,i), n=data.activities.filter(a=>a.date===iso).length;
    const marks=[book.races.some(r=>r.date===iso)?'Race':'',book.sessions.some(s=>s.date===iso && s.status!=='Skipped')?'Plan':'',n?n+' logged':''].filter(Boolean);
    const cell=button([i+1,el('span',{},marks.map(m=>el('i',{class:m==='Race'?'gold':m==='Plan'?'blue':'mint'})))],()=>{state.selected=iso;state.week=monday(iso);refresh();},'cell'+(iso===date?' chosen':'')+(iso===today?' today':''));
    cell.setAttribute('aria-label',[full(iso),...marks].join(', '));return cell;
  }));
  const week=book.sessions.filter(s=>s.date>=start&&s.date<=shift(start,6)&&s.type!=='Rest' && s.status!=='Skipped');
  return {eyebrow:monthly?'Calendar':'Training / Planner',title:[monthly?d.toLocaleDateString('en',{month:'long',year:'numeric'}):short(start)+' – '+short(shift(start,6))],controls,
    body:grid(monthly?card('Monthly activity',{w:7},cells(),fine('Gold · race     Blue · planned     Mint · recorded')):card('Training week',{w:12,pill:week.filter(s=>done.has(s.id)).length+' / '+week.length+' complete'},weekStrip(data,state,start),actions(goal&&canPlan(goal,today)&&button(planned(book,data.activities,today,goal.id).length?'Rebuild race plan':'Build race plan',()=>buildPlan(goal,data),'btn primary'),
      button('Preview starter week',()=>draft(start,today)),link('Month view','#calendar'),
      fromPlan.length&&button('Remove race plan',()=>ask('Remove race plan?',`This deletes ${fromPlan.length} upcoming sessions that came from a race plan, including any you edited. Completed and past sessions stay.`,
        ()=>save(s=>{const gone=new Set(fromPlan.map(x=>x.id));s.sessions=s.sessions.filter(x=>!gone.has(x.id));}),'Remove plan')))),
      card(full(date),{w:monthly?5:7},actions(button('Plan session',()=>session({date}),'btn primary'),date<=today&&button('Check in',()=>journal(date)),button('Add race',()=>race({date}))),
        other.map(r=>row(r.name,r.km+' km · '+r.status,button('Edit race',()=>race(r)))),
        agenda.map(s=>row(s.type+(s.minutes?' · '+s.minutes+' min':''),[done.has(s.id)?'Completed':s.status==='Auto'?'Planned':s.status,
          plannedActual(s,done.get(s.id))||[s.km&&s.km+' km',s.pace&&s.pace+' /km'].filter(Boolean).join(' at '),s.note,s.original&&'Moved from '+s.original].filter(Boolean).join(' · '),
          button('Edit / move',()=>session(s)),button('Delete',()=>remove('sessions',s)))),
        logbook.map(a=>row(a.name,hm(a.seconds)+' h'+(a.meters?' · '+num(a.meters/1000,2)+' km':''),button('Details',()=>openActivity(a)))),
        !agenda.length&&!other.length&&!logbook.length?nothing('Open day. Add a workout or leave it free.'):null,
        date<=today && date>=data.days[0].date?button('View daily readings',()=>{state.day=date;location.hash='home';}):null),
      card('Workout templates',{w:monthly?12:5},fine('Reuse a past session or start with a preset.'),
        [...new Map([...book.sessions].reverse().filter(s=>s.type!=='Rest' && !s.plan).map(s=>[s.type+' '+(s.note||''),s])).values()].slice(0,5).map(s=>row(s.type,s.note,button('Use',()=>session({date,type:s.type,minutes:s.minutes,km:s.km,pace:s.pace,note:s.note})))),
        actions(button('Upper body',()=>session({date,type:'Upper body',note:'Press, row, pulldown and arms'})),button('Lower body',()=>session({date,type:'Lower body',note:'Squat, hinge and calves'})),button('Easy run',()=>session({date,type:'Easy run',note:'Conversational effort'})),
          button('Tempo run',()=>session({date,type:'Tempo run',note:'10 min easy, 20 min comfortably hard, 5 min easy'})),button('Intervals',()=>session({date,type:'Intervals',note:'10 min easy, 6 × 2 min hard with 2 min easy between, 5 min easy'})))) )};
}
