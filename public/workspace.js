import { el } from './charts.js';
import { emptyState, validate } from './training.js';
import { measurements,parsePDF } from './evolt.js';

export let local=true,ai=false,book,refresh;
let version,key,saving=false;
export const button=(text,onclick,cls='btn')=>el('button',{type:'button',class:cls,onclick},text);
export const actions=(...nodes)=>el('div',{class:'actions'},nodes);
export const link=(text,href)=>el('a',{class:'btn',href,rel:'noreferrer',target:href.startsWith('https:')?'_blank':null},text);
export const note=text=>el('p',{class:'fine'},text);
export const error=e=>notice(e.message||String(e),true);
export function notice(text,alert=false) {
  let box=document.querySelector('#notice');
  if (!box) { box=el('div',{id:'notice',role:'status'});document.body.append(box); }
  box.hidden=false;box.textContent=text;box.classList.toggle('alert',alert);
  clearTimeout(box.timer);box.timer=setTimeout(()=>box.hidden=true,5000);
}
export async function request(path,body) {
  const r=await fetch(path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
  const value=await r.json().catch(()=>null);
  if (!r.ok || !value) throw Object.assign(Error(value?.error || 'Private storage is unavailable. Try again.'),{status:r.status});
  return value;
}
export async function loadBook(demo,draw) {
  key=demo?'training.demo':'training.personal';
  // Only the Vercel copy has no /profile. Any other failure must not fall back to browser storage.
  let saved=await request('/profile').catch(e=>{if(e.status!==404)throw e;});
  local=!!saved;
  saved??=JSON.parse(localStorage.getItem(key)||'{}');
  book=validate({...emptyState(),...saved.state});
  version=saved.version||0;ai=!!saved.ai;refresh=draw;
}
/** Picks up entries saved on another device. Returns whether anything changed. */
export async function sync() {
  if (!local || saving) return false;
  const saved=await request('/profile');
  if (saving || saved.version===version) return false;
  book=validate({...emptyState(),...saved.state});version=saved.version;
  return true;
}
export async function save(change) {
  if (saving) throw Error('A save is still in progress.');
  const state=structuredClone(book);
  change(state);
  validate(state);
  saving=true;
  try {
    if (local) version=(await request('/profile',{state,version})).version;
    else {
      const commit=()=>{
        if ((JSON.parse(localStorage.getItem(key)||'{}').version||0)!==version) throw Error('Changes in another tab. Reload before editing.');
        localStorage.setItem(key,JSON.stringify({version:version+1,state}));version++;
      };
      if (navigator.locks) await navigator.locks.request(key,commit); else commit();
    }
    book=state;
  } finally { saving=false; }
  refresh();
}
export function upsert(state,key,r) {
  const i=state[key].findIndex(x=>x.id===r.id);
  if (i<0) state[key].unshift({...r,id:r.id||crypto.randomUUID()}); else state[key][i]=r;
}
export const put=(key,r)=>save(s=>upsert(s,key,r));
export function modal(title) {
  const content=el('div',{class:'modal-body'}),msg=el('p',{role:'alert',class:'error'});
  const dlg=el('dialog',{'aria-label':title,onclose:()=>dlg.remove()},el('div',{class:'dialog-head'},el('h2',{},title),button('Close',()=>dlg.close())),content,msg);
  document.body.append(dlg);dlg.showModal();
  return {dlg,content,fail:e=>{msg.textContent=e.message;msg.scrollIntoView({block:'nearest'});}};
}
export function ask(title,text,fn,label='Confirm') {
  const {dlg,content,fail}=modal(title);
  content.append(el('p',{},text),button(label,async()=>{try{await fn();dlg.close();}catch(e){fail(e);}},'btn primary'));
}
export const remove=(key,r)=>ask('Delete entry?', 'This permanently removes the selected record from your profile.',()=>save(s=>s[key]=s[key].filter(x=>x.id!==r.id)),'Delete');
export const options=(items,value)=>items.map(i=>el('option',{selected:i===value,value:i},i));
export function field([name,label,type='text',required=false,more={}],values) {
  const value=values[name]??'', attrs={name,required,...more};
  const input=Array.isArray(type)?el('select',attrs,options(type,value)):type==='textarea'?el('textarea',{maxlength:4000,...attrs},value):
    el('input',{type,value, ...(type==='number'?{step:'any',min:0,max:20000}:{maxlength:160}),...attrs});
  return el('label',{class:type==='textarea'?'span':''},label,input);
}
export function form(fields,values,submit,fail,label='Save') {
  const send=el('button',{type:'submit',class:'btn primary'},label);
  return el('form',{class:'fields',onsubmit:async e=>{
    e.preventDefault();
    const r={...values};
    for (const input of e.target.elements) if (input.name) {
      r[input.name]=input.type==='number'?(input.value===''?null:input.valueAsNumber):input.value.trim();
      if (input.required && !r[input.name] && r[input.name]!==0) return fail(Error('Complete the required fields.'));
    }
    send.disabled=true;
    try { await submit(r); } catch(e) {fail(e);} finally {send.disabled=false;}
  }},fields.map(f=>field(f,values)),el('div',{class:'span'},send));
}
export function edit(title,fields,r,submit,help) {
  const {dlg,content,fail}=modal(title);
  if (help) content.append(note(help));
  content.append(form(fields,r,async v=>{await submit(v);dlg.close();},fail));
}
export function download(filename,text,type='application/json') {
  const a=el('a',{download:filename,href:URL.createObjectURL(new Blob([text],{type}))});
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
export function backup() {
  const input=el('input',{type:'file',accept:'.json',hidden:true,onchange:async()=>{
    try {
      const file=input.files[0];if (!file || file.size>2000000) throw Error('Choose a backup under 2 MB.');
      const restored=validate(JSON.parse(await file.text()));
      ask('Restore backup?',`Replace your profile, plans and history with the backup (${restored.scans.length} scans, ${restored.sessions.length} sessions)? Export your current data first.`,
        ()=>save(s=>Object.assign(s,restored)),'Replace records');
    }catch(e){error(e);}finally{input.value='';}
  }});
  return actions(input,button('Download backup',()=>download('personal-wellness.json',JSON.stringify(book,null,2))),button('Restore backup',()=>input.click()));
}
export async function scanEditor(scan={},file=null) {
  const {dlg,content,fail}=modal(file?'Review Evolt report':scan.id?'Edit scan':'Enter a scan');
  const canvas=el('canvas',{'aria-label':'First page of uploaded report'});
  if (file) {
    content.append(note('Reading the report on this device…'));
    try {
      const {reportName,...parsed}=await parsePDF(file,canvas);
      scan=parsed;
      if (!dlg.open) return;
      if (book.scans.some(s=>s.hash===scan.hash || s.time===scan.time)) throw Error('Already imported. Choose Edit in scan history to make corrections.');
      const name=book.profile.name?.trim().toLowerCase();
      const matched=name && reportName.toLowerCase().split(/\s+/).includes(name);
      const identity=matched?'First name matches your profile.':'Confirm this report belongs to you.';
      content.replaceChildren(note((reportName||'Name unavailable')+' · '+identity),
        el('details',{open:!matched},el('summary',{},'Compare with original report'),canvas));
      try { validateScan(scan); } catch(e) { content.append(el('p',{class:'error'},e.message)); }
    }catch(e){
      content.replaceChildren(button('Enter manually',()=>{dlg.close();scanEditor();}));
      fail(Error(e.name==='PasswordException'?'Unlock the PDF first.':e.message));return;
    }
  }
  content.append(note('Verify the name, time and values before saving. '+(scan.units==='lb'?'Pounds converted to kg. ':'')+'Weight, muscle mass and body fat % are required. Report suggestions stay separate from active nutrition targets. The PDF is discarded.'));
  const fields=[['time','Scan time','datetime-local',true,{class:'stamp'}],...Object.entries(measurements).map(([k,l])=>[k,l,'number',['weight','muscle','pct'].includes(k)]),['conditions','Conditions and corrections','textarea']];
  content.append(form(fields,scan,async r=>{
    await put('scans',{...r,source:scan.source||'Manual',edited:new Date().toISOString()});dlg.close();notice('Scan saved.');
  },fail,'Save confirmed scan'));
}
export function uploader() {
  const input=el('input',{type:'file',accept:'.pdf,application/pdf',hidden:true,onchange:()=>{if(input.files[0])scanEditor({},input.files[0]);input.value='';}});
  return el('div',{class:'drop',ondragover:e=>e.preventDefault(),ondrop:e=>{e.preventDefault(); if(e.dataTransfer.files[0])scanEditor({},e.dataTransfer.files[0]);}},
    input,actions(button('Import Evolt PDF',()=>input.click(),'btn primary'),button('Enter manually',()=>scanEditor())),note('Drop a PDF here · up to 10 MB · read on this device'));
}
