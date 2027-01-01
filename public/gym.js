// One screen for a whole gym session. The draft stays in this browser until it is saved or discarded.
import {el} from './charts.js';
import {short,num,clock,fine,nothing} from './ui.js';
import {book,save,sync,upsert,button,actions,ask,modal,notice,options,error} from './workspace.js';
import {lastLift,gymLogs,muscles} from './training.js';

export function gym(data) {
  const KEY=data.demo?'gym.demo':'gym.draft', acts=data.activities;
  let draft=null, rest=0, ticker;
  try {draft=JSON.parse(localStorage.getItem(KEY));} catch {}
  const keep=()=>localStorage.setItem(KEY,JSON.stringify(draft));
  const {dlg,content,fail}=modal('Gym session');
  dlg.classList.add('gym');
  dlg.addEventListener('close',()=>clearInterval(ticker));

  const timer=el('b',{role:'timer'},'Ready'), seconds=el('select',{'aria-label':'Rest time',onchange:e=>{draft.rest=+e.target.value;keep();}},
    [60,90,120,180,240].map(s=>el('option',{value:s},clock(s).replace(/^0/,'')+' rest')));
  function tick() {
    const left=Math.ceil((rest-Date.now())/1000); // from the clock, so it stays right while the phone sleeps
    timer.textContent=left>0?clock(left).replace(/^0/,''):'Go';
    if (left<=0) {clearInterval(ticker);navigator.vibrate?.(300);}
  }
  function startRest() {clearInterval(ticker);rest=Date.now()+draft.rest*1000;tick();ticker=setInterval(tick,500);}

  function item(name,muscle) {
    const last=lastLift(acts,name), first=last?.sets[0];
    return {name,muscle:muscle||last?.muscle||muscles[0],kg:first?.kg??0,reps:first?.reps??8,sets:[]};
  }
  function begin(names) {
    draft={date:data.today,started:Date.now(),rest:90,items:names.map(n=>item(n))};
    keep();draw();
  }
  function stepper(x,key,label,by,min) {
    const input=el('input',{type:'number',inputmode:'decimal',value:x[key],min,step:key==='kg'?'any':1,'aria-label':x.name+' '+label,onchange:()=>{x[key]=input.valueAsNumber;keep();}});
    const move=n=>{x[key]=Math.max(min,Math.round(((input.valueAsNumber||0)+n)*100)/100);input.value=x[key];keep();};
    return el('div',{class:'stepper'},button('−',()=>move(-by)),el('label',{},label,input),button('+',()=>move(by)));
  }
  function exercise(x) {
    const last=lastLift(acts,x.name);
    return el('section',{class:'lift'},el('div',{class:'top'},el('h3',{},x.name),button('Remove',()=>{
      const go=()=>{draft.items=draft.items.filter(i=>i!==x);keep();draw();};
      if (x.sets.length) ask('Remove '+x.name+'?','Its '+x.sets.length+' logged sets will be removed from this session.',async()=>go(),'Remove'); else go();
    })),
      fine(last?'Last time, '+short(last.date)+' · '+last.sets.map(s=>num(s.kg,2)+' × '+(s.reps??'?')).join(', ')+(last.average?' (set average, heaviest '+num(last.top,2)+' kg)':''):'First time logging this · '+x.muscle),
      el('div',{class:'steppers'},stepper(x,'kg','kg',2.5,0),stepper(x,'reps','reps',1,1)),
      button('Add set '+(x.sets.length+1),()=>{
        if (!Number.isFinite(x.kg) || x.kg<0 || !Number.isInteger(x.reps) || x.reps<1) return fail(Error('Enter a weight of 0 kg or more and whole reps.'));
        fail(Error(''));x.sets.push({kg:x.kg,reps:x.reps});
        const next=last?.sets[x.sets.length];
        if (next) {x.kg=next.kg;x.reps=next.reps??x.reps;}
        keep();startRest();draw();
      },'btn primary'),
      x.sets.length?el('div',{class:'actions'},x.sets.map((s,i)=>{
        const chip=button(num(s.kg,2)+' × '+s.reps+' ✕',()=>{x.sets.splice(i,1);keep();draw();});
        chip.setAttribute('aria-label',`Remove set ${i+1}, ${s.kg} kg for ${s.reps} reps`);return chip;
      })):null);
  }
  function add() {
    const names=[...new Set(acts.flatMap(a=>a.exercises).filter(e=>e.primary.length).map(e=>e.name))];
    const muscle=el('select',{'aria-label':'Primary muscle'},options(muscles,muscles[0]));
    const input=el('input',{required:true,maxlength:160,list:'lifts',placeholder:'Exercise name','aria-label':'Exercise name',oninput:()=>{const m=lastLift(acts,input.value.trim())?.muscle;if(m)muscle.value=m;}});
    return el('form',{class:'add',onsubmit:e=>{
      e.preventDefault();
      const name=input.value.trim();
      if (!name) return;
      if (draft.items.some(x=>x.name.toLowerCase()===name.toLowerCase())) return fail(Error('That exercise is already in this session.'));
      draft.items.push(item(name,muscle.value));keep();draw();
    }},input,el('datalist',{id:'lifts'},names.map(n=>el('option',{value:n}))),muscle,el('button',{class:'btn'},'Add exercise'));
  }
  function finish() {
    const minutes=el('input',{type:'number',min:1,max:600,step:1,required:true,value:Math.max(1,Math.min(180,Math.round((Date.now()-draft.started)/60000)))});
    return el('form',{class:'add',onsubmit:async e=>{
      e.preventDefault();
      const logs=gymLogs(draft,minutes.valueAsNumber), send=e.submitter;
      if (!logs.length) return fail(Error('Add at least one set first.'));
      send.disabled=true;
      try {
        await sync(); // another device may have saved while this session was open
        await save(s=>logs.forEach(l=>upsert(s,'logs',l)));
        localStorage.removeItem(KEY);dlg.close();notice('Session saved.');
      } catch(err) {fail(err);} finally {send.disabled=false;}
    }},el('label',{},'Session minutes',minutes),el('button',{class:'btn primary'},'Finish and save'),
      button('Discard',()=>ask('Discard this session?','The sets you logged here will be lost.',async()=>{localStorage.removeItem(KEY);dlg.close();},'Discard')));
  }
  function draw() {
    const spot=dlg.scrollTop;
    if (!draft) {
      const past=acts.filter(a=>a.sport==='strength').map(a=>({date:a.date,names:[...new Set(a.exercises.filter(e=>e.primary.length).map(e=>e.name))]})).filter(a=>a.names.length);
      const unique=[...new Map([...past].reverse().map(a=>[[...a.names].sort().join(),a])).values()].reverse().slice(0,4);
      content.replaceChildren(unique.length?fine('Repeat a past session with its last weights filled in, or start empty.'):nothing('Log your first session here. Next time its weights are filled in for you.'),
        ...unique.map(a=>el('div',{class:'entry'},el('div',{},el('strong',{},short(a.date)),fine(a.names.join(', '))),button('Repeat',()=>begin(a.names),'btn primary'))),
        actions(button('Start empty',()=>begin([]))));
      return;
    }
    seconds.value=draft.rest;
    content.replaceChildren(el('div',{class:'rest'},timer,seconds,button('Restart',startRest)),
      draft.date!==data.today?fine('Started on '+short(draft.date)+'. It will be saved to that day.'):'',
      ...draft.items.map(exercise),add(),finish(),
      fine('Joins a Garmin strength activity from the same day. If your watch also named these exercises, delete one copy so sets are not counted twice.'));
    dlg.scrollTop=spot;
  }
  draw();
}
