import {el,lines,ring} from './charts.js';
import {gym} from './gym.js';
import {short,full,shift,num,hm,mean,unit,card,grid,tiles,tile,big,fine,nothing} from './ui.js';
import {local,ai,book,save,put,button,actions,link,edit,remove,backup,request,modal,download,error,refresh} from './workspace.js';
import {daysBetween,monday,periodBounds,summary,weightReview,guidance,matches,kind,raceList} from './training.js';
import {row,fold,session,journal,log,race as editRace,weekStrip,select} from './planner.js';
import {manualLogs} from './progress.js';

const upcoming=today=>book.races.find(r=>r.date>=today && r.status==='Registered');
const names={training:'Log training',planner:'Open planner',body:'View scans',races:'Review races',journal:'Journal'};
const profileFields=[['name','First name'],['goal','Current focus',['Marathon + muscle','Running','Muscle gain','Recovery']],['weight','Target weight · kg','number'],['muscle','Target muscle · kg','number'],['availability','Available training days'],['equipment','Equipment'],['diet','Dietary preferences or restrictions'],['health','Injuries and constraints','textarea'],['context','Approved notes from ChatGPT or your coach','textarea'],['contextSource','Note source and date'],['priority','Show first',['Running','Muscle']]];
const nutritionFields=['Training','Rest'].flatMap(day=>['Calories','Protein','Carbs','Fat'].map(m=>[day+m,day+' · '+m+(m==='Calories'?' (kcal)':' (g)'),'number',false,{min:1}]));
function preferences(fields,title) {
  edit(title,fields,book.profile,p=>save(s=>Object.assign(s.profile,Object.fromEntries(fields.map(([k])=>[k,p[k]])))),'Saved on this device. Blank nutrition targets use Garmin goals when available.');
}
export function homeCards(data,state,stale) {
  const {today,activities:acts}=data, race=upcoming(today), scan=book.scans[0], prev=book.scans[1];
  const rec=guidance(book,acts,today,stale,data.days.at(-1)), last=summary(acts,shift(today,-27),today);
  const choice=book.decisions.find(d=>d.date===today && d.title===rec.title && d.choice==='Not today');
  const skip=()=>put('decisions',{date:today,title:rec.title,choice:'Not today'}).catch(error);
  const weeks=[-21,-14,-7,0].map(n=>summary(acts,shift(today,n-6),shift(today,n)));
  function weekly(metric,value) {
    const points=weeks.map(w=>w[metric]), peak=Math.max(...points);
    if (!peak) return value;
    const label='Weekly '+metric+', oldest first · '+points.join(', ');
    return el('div',{class:'weekly'},value,el('div',{class:'spark',role:'img','aria-label':label,title:label},
      el('div',{class:'bars'},points.map(n=>el('span',{style:`height:${Math.max(3,Math.round(n/peak*38))}px`}))),
      el('small',{},metric+' / week')));
  }
  const planWeek=()=>{
    const start=monday(shift(today,6));
    state.week=state.selected=start;state.month=start.slice(0,7);location.hash='planner';
  };
  const hasPlan=book.sessions.some(s=>s.date>=today && s.status!=='Skipped');
  const main=rec.action==='gym'?button('Start workout',()=>gym(data),'btn primary'):rec.action==='planner'&&!hasPlan?button('Plan my week',planWeek,'btn primary'):link(names[rec.action],'#'+rec.action);
  main.classList.add('primary');
  const focus=card('Today’s focus',{w:7,pill:book.profile.goal||null},
    el('h3',{},rec.title),el('p',{},rec.why),
    fold('Why this suggestion?',fine(rec.alternative),fine('Based on your check-in, plan and available records through '+short(today)+'.')),
    actions(main,rec.session?button('Move or skip',()=>session(rec.session)):choice?fine('Set aside for today.'):button('Not today',skip)));
  const d=data.days.at(-1), check=book.journal.find(j=>j.date===today);
  const ready=card('Readiness',{w:5,pill:'Estimate'},el('div',{class:'ready'},ring(d.ready?.value),
      tiles(tile(hm(d.sleep),'sleep · h:mm'),tile(num(d.hrv),'HRV · ms'),tile(num(d.rhr),'resting · bpm'),tile(num(d.bbNow),'Body Battery'))),
    d.ready?fold('How readiness is estimated',fine('The average of these parts, each out of 100. It is not a Garmin measurement.'),
      fine(Object.entries(d.ready.parts).map(([k,v])=>({sleep:'Sleep score',hrv:'HRV',rhr:'Resting pulse',battery:'Body Battery'})[k]+' '+v).join(' · '))):fine('Needs at least two of sleep score, HRV, resting heart rate and Body Battery.'),
    actions(button(check?'Edit check-in':'Check in',()=>journal(today)),check?fine('You feel: '+check.feeling):null,link('More →','#recovery')));
  const saved=book.races.find(r=>r.date>=today && r.status==='Interested'), idea=saved||raceList.find(r=>r.date>=today && !book.races.some(x=>x.name===r.name && x.date===r.date));
  const countdown=card('Race',{w:4,pill:race?.status},race?[big(daysBetween(today,race.date),'days to go'),el('h3',{},race.name),fine([race.km+' km',full(race.date),race.city].filter(Boolean).join(' · '))]:
      idea?[fine(saved?'You saved this race. Mark it as registered to start the countdown.':'No registered race yet. Next on the calendar:'),el('h3',{},idea.name),fine([full(idea.date),idea.city].filter(Boolean).join(' · '))]:nothing('Add a registered race to start a countdown.'),
    actions(!race&&idea&&button(saved?'Update status':'Save race',()=>{const {distances,...base}=idea;editRace({...base,km:base.km??distances[0]});}),link('Races →','#races')));
  const running=card('Running',{w:4,pill:'28 days'},weekly('km',big(last.km,'km')),fine(`${last.runs} runs · ${last.longest} km longest run`),actions(link('View running →','#training')));
  const muscle=card('Muscle & strength',{w:4,pill:scan?'Evolt · '+short(scan.time.slice(0,10)):'28 days'},
    weekly('sets',scan?big(scan.muscle,'kg skeletal muscle'):big(last.gym,'strength sessions')),
    fine([scan&&scan.weight+' kg body weight',scan&&scan.pct+'% fat',prev&&num(scan.muscle-prev.muscle,2)+' kg muscle change',last.sets+' sets in 28 days'].filter(Boolean).join(' · ')),
    book.profile.muscle&&scan?fine('Muscle goal · '+book.profile.muscle+' kg'):null,actions(link('Body scans →','#body'),link('Strength →','#strength')));
  return [focus,ready,card('Your week',{w:12,pill:'Mon – Sun'},weekStrip(data,state,monday(today),true)),
    ...(book.profile.priority==='Muscle'?[muscle,running]:[running,muscle]),countdown];
}
export function journalPage(data) {
  const days=[...book.journal].sort((a,b)=>b.date.localeCompare(a.date));
  const weights=days.filter(d=>d.weight).reverse();
  return {eyebrow:'Journal',title:['How are you feeling?'],controls:[button('Check in',()=>journal(data.today),'btn primary')],
    body:grid(card('Daily notes',{w:7},days.length?days.map(d=>row(full(d.date)+' · '+d.feeling,[d.note,d.fuel,d.weight&&d.weight+' kg'].filter(Boolean).join(' · '),button('Edit',()=>journal(d.date)),button('Delete',()=>remove('journal',d)))):nothing('Use a check-in to record energy, discomfort, weight and fueling. Select earlier days from Calendar.')),
      card('Morning weight',{w:5},lines({series:[{name:'Weight',values:weights.map(d=>d.weight)}],labels:weights.map(d=>short(d.date)),fmt:unit('kg',1),tick:v=>num(v,1)}),fine('Use comparable morning measurements. Goal · '+(book.profile.weight?book.profile.weight+' kg':'unset'))),
      card('Plan decisions',{w:12},book.decisions.length?book.decisions.map(d=>row(d.title,d.date+' · '+d.choice,button('Remove',()=>remove('decisions',d)))):fine('Choices and session moves appear here.')))};
}
export function settings(data) {
  const p=book.profile;
  return {eyebrow:'More / Profile',title:[p.name?p.name+'’s profile':'Athlete profile'],controls:[button('Edit profile',()=>preferences(profileFields,'Edit profile'),'btn primary')],
    body:grid(card('Goals & availability',{w:6},row(p.goal||'Set a focus',p.availability||'Choose training days'),tiles(tile(p.weight||'—','target kg'),tile(p.muscle||'—','muscle goal · kg')),
      fine([p.equipment,p.diet,p.health].filter(Boolean).join(' · ')),actions(button('Nutrition targets',()=>preferences(nutritionFields,'Nutrition targets')),link('Import scans','#body'))),
    card('Personal context',{w:6},fine('Paste selected context into Edit profile. Only information you choose to save is available to the coach. No automatic access to ChatGPT conversations.'),
      row(p.contextSource||'Saved notes',p.context||'No notes yet.'),link('Ask coach','#coach')),
    card('Storage & backup',{w:6},fine(local?'Records stay in the private local database, separate from Garmin.':'Saved only in this browser on this device. Clearing browser data will erase these records.'),
      fine('Backups include private measurements, goals and notes. Keep them private. Garmin data and raw PDFs are excluded.'),backup()),
    card('Manual log',{w:6},actions(button('Log run',()=>log(data.today,'run')),button('Log exercise',()=>log(data.today,'strength'))),manualLogs()))};
}

export function nutrition(data,v) {
  const today=data.today, d=v.days.at(-1), p=book.profile, e=d.eaten||{};
  const mode=data.activities.some(a=>a.date===today && ['strength','run'].includes(a.sport)) || book.sessions.some(s=>s.date===today&&s.status!=='Skipped'&&s.type!=='Rest')?'Training':'Rest';
  const metrics=['Calories','Protein','Carbs','Fat'], goal=m=>p[mode+m]||d.goal?.[m.toLowerCase()];
  const left=m=>goal(m)&&e[m.toLowerCase()]!=null?Math.round(goal(m)-e[m.toLowerCase()]):null;
  const logged=v.days.filter(r=>r.eaten?.calories), avg=mean(logged.map(r=>r.eaten.calories));
  const foods=p.diet?'Check choices against your preferences · '+p.diet:'Use foods you already tolerate.';
  const protein=left('Protein'),carbs=left('Carbs'),scan=book.scans[0];
  const long=book.sessions.find(s=>s.date>=today && s.type==='Long run' && s.status!=='Skipped');
  return [card('Your targets',{w:6,pill:mode+' day'},
    tiles(metrics.map(m=>tile(goal(m)||'—',m+(m==='Calories'?' · kcal':' · g')+(left(m)==null?'':left(m)<0?' · '+(-left(m))+' over':' · '+left(m)+' left')))),
    fine(avg?`${num(avg)} kcal average across ${logged.length} logged days. Partial logs affect the average.`:'Missing food logs are unknown. No intake assumed.'),
    actions(button('Edit targets',()=>preferences(nutritionFields,'Nutrition targets')),link('Weight trend','#journal'))),
    card('Fuel your training',{w:6},row('Next meal',protein>15?'Include a protein source such as tofu, eggs or fish.':carbs>30?'Consider rice, oats or fruit with a familiar protein source.':'Review your food log and appetite before adjusting portions.'),
      fine(foods),fold('Weekly grocery ideas',fine('Choose a protein, a carbohydrate staple, fruit, vegetables and a fat source. Try tofu with rice and vegetables, oats with banana, or eggs on toast. Substitute for allergies and restrictions.')),
      row(long?'Long run · '+short(long.date):'Long-run practice',long?.minutes>=60 && long.minutes<=150?`For ${long.minutes} min, a practice range is ${Math.round(long.minutes/2)}–${long.minutes} g carbohydrate total. Start with familiar foods.†`:'Plan fluids and familiar foods before longer sessions. Record what you tolerated.'),
      actions(button('Log fueling',()=>journal(today)),link('† AIS guidance ↗','https://www.ausport.gov.au/ais/nutrition/supplements/group_a/sports-foods2/sports-bar2/how-and-when-do-i-use-it'))),
    card('Muscle gain review',{w:6},fine(weightReview(book.journal,today)),
      scan?fold('From your '+short(scan.time.slice(0,10))+' scan',
        fine(`At ${scan.weight} kg, 1.6–2.0 g/kg works out to about ${Math.round(scan.weight*1.6)}–${Math.round(scan.weight*2)} g of protein per day. This is an example within the ISSN range for healthy exercising adults.`),
        scan.proteinMin&&scan.proteinMax?fine(`Evolt suggests ${scan.proteinMin}–${scan.proteinMax} g per day. Your active targets stay separate.`):null,
        link('ISSN guidance ↗','https://pmc.ncbi.nlm.nih.gov/articles/pmid/28642676/')):null,
      actions(link('Log weight','#journal'),link('Review lifts','#strength'))),
    card('Protein by meal',{w:6},d.meals.some(m=>m.protein!=null)?tiles(d.meals.filter(m=>m.protein!=null).map(m=>tile(num(m.protein)+' g',m.name))):nothing('Meal-level protein is unavailable.'))];
}
export function recap(data,state) {
  const period=state.period||'Week', offset=state.recapOffset||0;
  const {from,to}=periodBounds(data.today,period,offset);
  const within=r=>r.date>=from && r.date<=to;
  const metrics=summary(data.activities,from,to), plans=book.sessions.filter(s=>within(s) && s.type!=='Rest');
  const done=matches(plans,data.activities), runs=plans.filter(s=>kind(s.type)==='run');
  const lifts=data.activities.filter(a=>within(a) && a.sport==='strength').flatMap(a=>a.exercises);
  const top=lifts.filter(e=>e.max>0).sort((a,b)=>b.max-a.max)[0];
  const volume=lifts.reduce((n,e)=>n+(e.volume||0),0);
  const nights=data.days.filter(d=>within(d)&&d.sleep);
  const coverage=from+' to '+to+' · '+(from<data.days[0].date?'Partial Garmin history from '+data.days[0].date:'Available records only');
  const details=[
    runs.length?`${runs.filter(s=>done.has(s.id)).length} of ${runs.length} planned runs completed`:null,
    volume?num(volume)+' kg lifted':'No lifting volume recorded',
    top?`Heaviest recorded load · ${top.name} ${num(top.max,2)} kg`:null,
    nights.length?`Average sleep · ${hm(mean(nights.map(d=>d.sleep)))} over ${nights.length} nights`:'Sleep unknown',
  ].filter(Boolean).join(' · ');
  const review=[plans.length>done.size?'Check unmatched workouts before moving missed sessions.':'Compare your longest run with your recovery notes before adding distance.',
    metrics.gym?'Check your top lifts and soreness before increasing load.':'Check for missing gym logs or plan your next strength session.'];
  const text=[coverage,`${metrics.km} km · ${metrics.runs} runs · ${metrics.longest} km longest`,
    `${metrics.gym} strength sessions · ${metrics.sets} sets`,plans.length?`${done.size} of ${plans.length} planned sessions completed`:null,details,...review].filter(Boolean).join('\n');
  const move=n=>{state.recapOffset=n;refresh();};
  return card('Training recap',{w:12},actions(select('Recap period',['Week','Month','Year'],period,v=>{state.period=v;move(0);}),
    from>data.days[0].date&&button('Previous '+period.toLowerCase(),()=>move(offset-1)),
    offset<0&&button('Next '+period.toLowerCase(),()=>move(offset+1)),button('Export recap',()=>download('recap.txt',text,'text/plain'))),
    fine(coverage),tiles(tile(metrics.km,'km'),tile(metrics.runs,'runs'),tile(metrics.longest,'longest · km'),tile(metrics.gym,'gym sessions'),tile(metrics.sets,'sets'),plans.length?tile(done.size+' / '+plans.length,'planned completed'):null),
    fine(details),fold('Two things to review',...review.map(fine)),actions(link('Review plan','#planner'),link('Journal','#journal')));
}
function answer(q,data,stale) {
  const {today,activities:acts}=data, [s,p]=book.scans, race=upcoming(today), g=guidance(book,acts,today,stale,data.days.at(-1));
  const stats=summary(acts,shift(today,-27),today), before=summary(acts,shift(today,-55),shift(today,-28));
  const lead=`${g.title}. ${g.why} ${g.alternative}`;
  if (/bulk|gaining|gain muscle|gain weight/i.test(q)) return weightReview(book.journal,today)+' '+stats.gym+' strength sessions logged in the past 28 days. Review your lifts in Strength and compare your protein goal in Fuel.';
  if (/scan|mass|body fat|weight/i.test(q)) return !s?'Import your latest Evolt scan in Body.':`${s.time.slice(0,10)} · ${s.weight} kg, ${s.muscle} kg skeletal muscle, ${s.pct}% fat. `+(p?`Measured change since ${p.time.slice(0,10)} · ${num(s.muscle-p.muscle,2)} kg muscle, ${num(s.pct-p.pct,2)} percentage points fat. Compare hydration, waist and lifts before drawing conclusions.`:'One scan is a baseline. Repeat under similar conditions before drawing conclusions.');
  if (/race|marathon|ayala|track/i.test(q)) return (race?`${race.name}, ${race.km} km in ${daysBetween(today,race.date)} days. `:'Set a registered race. ')+`${stats.km} km logged in 28 days, longest ${stats.longest} km. `+(race&&stats.longest<race.km/2?'Review missing runs and shorter options with a coach and organizer. Do not compress the build.':'Review your preparation and long-run recovery before committing.');
  if (/food|fuel|eat|protein|calor/i.test(q)) return 'Check logged meals and remaining targets in Fuel. Choose familiar carbohydrate-rich foods before a long run. '+(book.profile.diet||'Record stomach comfort afterwards.');
  if (/miss|move|leg|today|sore|rest/i.test(q)) return lead;
  if (/neglect|muscl|lift|gym/i.test(q)){
    const sets=acts.filter(a=>a.date>shift(today,-7)).flatMap(a=>a.exercises).flatMap(e=>e.primary);
    return 'Primary muscles logged in the last 7 days · '+([...new Set(sets)].join(', ')||'none')+'. Check missing exercise names and the Last trained view before adding volume.';
  }
  if (/run|progress|faster/i.test(q))return `Last 28 days · ${stats.runs} runs, ${stats.km} km. Previous 28 · ${before.runs} runs, ${before.km} km. Compare similar routes and effort in Running.`;
  return 'Local answers cover today, races, progress, scans, gym and fuel. '+lead;
}
export function coach(data,stale) {
  const input=el('textarea',{required:true,maxlength:600,placeholder:'What should I do today?', 'aria-label':'Question'});
  const output=el('div',{class:'conversation','aria-live':'polite'},(data.chat||[]).map(m=>row(m.q,m.a)));
  function show(q,a){
    data.chat=[{q,a},...(data.chat||[]).slice(0,5)]; // newest first
    output.prepend(row(q,a));input.value='';
  }
  function askLocal(q){if(q)show(q,answer(q,data,stale));}
  function preview(){
    const q=input.value.trim();if(!q)return input.focus();
    const {dlg,content,fail}=modal('Review before sending');
    const text=el('textarea',{rows:12,maxlength:12000,'aria-label':'Editable AI context'},[
      'Question: '+q,'Focus: '+(book.profile.goal||''),'Local analysis: '+answer(q,data,stale),
      '28-day totals: '+JSON.stringify(summary(data.activities,shift(data.today,-27),data.today)),
      'Next week: '+book.sessions.filter(s=>s.date>=data.today&&s.date<=shift(data.today,6)).map(s=>s.date+' '+s.type).join(', '),
      'Profile and constraints: '+[book.profile.availability,book.profile.equipment,book.profile.diet,book.profile.health,book.profile.context].filter(Boolean).join(' · '),
      'Recent conversation: '+(data.chat||[]).slice(0,2).map(m=>m.q+' '+m.a).join('\n')].join('\n').slice(0,12000));
    content.append(fine('Only the text below goes to OpenAI via your server. Remove anything private. API usage can incur charges. This is general training guidance.'),text,
      button('Send to OpenAI',async e=>{const b=e.currentTarget;b.disabled=true;try{const r=await request('/coach',{preview:text.value,consent:true});show(q,r.text);dlg.close();}catch(err){fail(err);}finally{b.disabled=false;}},'btn primary'));
  }
  return {eyebrow:'Personal coach',title:['Ask about your progress'],controls:[],body:grid(card('Ask coach',{w:8,pill:'Local by default'},
    el('form',{onsubmit:e=>{e.preventDefault();askLocal(input.value.trim());}},input,actions(el('button',{class:'btn primary'},'Ask locally'),ai&&button('Preview AI request',preview))),
    actions(['Today','My race','Scan progress','Running','Gym','Bulking','Fuel'].map(q=>button(q,()=>askLocal(q)))),output),
    card('Your context',{w:4},fine('Local replies use matching topics and your records. They cannot diagnose injuries or determine medical clearance.'),
      row(book.profile.goal||'Goals',book.profile.context||'Add selected ChatGPT notes to your profile.'),
      fine(ai?'AI is optional. Review each message before sending.':'To enable optional AI, set OPENAI_API_KEY on the local server and restart.'),actions(link('Profile','#settings'),link('Adjust plan','#planner'))))};
}
