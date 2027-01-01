// The numbered Evolt 360 report places values, reference intervals and labels in separate text runs.
export const measurements = {
  weight: 'Weight · kg', muscle: 'Skeletal muscle · kg', lean: 'Lean mass · kg', pct: 'Body fat · %',
  fat: 'Fat mass · kg', waist: 'Waist · cm', water: 'Body water · kg', visceral: 'Visceral level',
  area: 'Visceral area · cm²', ratio: 'Waist / hip', height: 'Height · cm', proteinMass: 'Body protein · kg',
  mineral: 'Mineral · kg', subcutaneous: 'Subcutaneous fat · kg', visceralMass: 'Visceral fat · kg',
  icf: 'Intracellular fluid · kg', ecf: 'Extracellular fluid · kg', bmr: 'BMR · kcal', tee: 'Expenditure · kcal',
  age: 'Bio age', bwi: 'BWI / 10',
};
export const regions = {leftArm:'Left arm', rightArm:'Right arm', torso:'Torso', leftLeg:'Left leg', rightLeg:'Right leg'};
for (const [k,v] of Object.entries(regions)) {
  measurements[k] = v + ' lean · kg';
  measurements[k+'Fat'] = v + ' fat · kg';
}
for (const [k,v] of Object.entries({kcal:'Calories',protein:'Protein · g', carbs:'Carbs · g', fatGoal:'Fat · g'})) {
  measurements[k+'Min'] = v+' low';
  measurements[k+'Max'] = v+' high';
}

export function validateScan(s) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s.time) || !Number.isFinite(Date.parse(s.time)) ||
      new Date(s.time+'Z').toISOString().slice(0,16)!==s.time || Date.parse(s.time)>Date.now()) throw Error('Check the scan date and time.');
  for (const k of Object.keys(measurements)) {
    if (s[k] != null && (!Number.isFinite(s[k]) || s[k] < 0 || s[k] > 20000)) throw Error('Check '+measurements[k]);
  }
  if (!(s.weight > 0 && s.weight < 700 && s.muscle > 0 && s.muscle <= (s.lean ?? s.weight) && s.pct > 0 && s.pct < 100))
    throw Error('Check weight, skeletal muscle mass and body fat percentage.');
  if (s.lean!=null && s.fat!=null && Math.abs(s.lean+s.fat-s.weight)>.3 ||
      s.lean != null && Math.abs(s.lean - s.weight*(1-s.pct/100)) > .5 ||
      s.fat != null && Math.abs(s.fat - s.weight*s.pct/100) > .5)
    throw Error('Weight, lean mass and fat do not agree. Check the report and units.');
}

export function extract(items, width, height) {
  const words = items.filter(i=>i.str?.trim()).map(i=>({
    text:i.str.trim(), x:i.transform[4]*595/width, y:(height-i.transform[5])*842/height,
  }));
  const text = words.map(w=>w.text).join(' ').toUpperCase();
  if (!text.includes('SKELETAL MUSCLE MASS') || !text.includes('BODY COMPOSITION') || !text.includes('BWI'))
    throw Error('This report needs manual review. Use manual entry for pictures or other layouts.');
  const cell = (x,y,right=x+98) => words.filter(w=>w.x>=x-5 && w.x<right && Math.abs(w.y-y)<9)
    .sort((a,b)=>a.x-b.x).map(w=>w.text).join(' ');
  const value = (...args) => {
    const m = cell(...args).match(/^\s*(\d+(?:[.,]\d+)?)/);
    return m ? Number(m[1].replace(',','.')) : null;
  };
  const date = cell(21,66,150).match(/(\d\d)[-/](\d\d)[-/](\d{4})\s+(\d\d:\d\d)/);
  const unit = cell(164,103,281).toLowerCase();
  if (!date || !/\b(kg|lbs?)\b/.test(unit)) throw Error('Unknown date or weight unit. Enter the measurements manually.');
  const s = {reportName:cell(164,66,360),time:`${date[3]}-${date[2]}-${date[1]}T${date[4]}`, source:'Evolt PDF · page 1',
    weight:value(164,103), waist:value(355,513), ratio:value(469,513), age:value(506,222), bwi:value(500,307)};
  if (/cm/i.test(cell(21,103))) s.height=value(21,103);
  for (const [x,keys] of [[21,'lean muscle proteinMass mineral water'],[164,'fat subcutaneous visceralMass area pct'],[307,'visceral icf ecf bmr tee']])
    keys.split(' ').forEach((key,i)=>s[key]=value(x,181+40*i));
  for (const [key,x,y] of [['leftArm',23,463],['rightArm',355,463],['torso',23,511],['leftLeg',23,558],['rightLeg',355,558]]) {
    s[key]=value(x,y); s[key+'Fat']=value(x+115,y);
  }
  for (const [key,x] of [['kcal',57],['protein',201],['carbs',339],['fatGoal',479]]) {
    const pair=cell(x,647).match(/(\d+)\s*g?\s*[-–]\s*(\d+)/i);
    if (pair) { s[key+'Min']=+pair[1]; s[key+'Max']=+pair[2]; }
  }
  s.units=unit.includes('lb')?'lb':'kg';
  const massCells=[cell(21,181),cell(21,221),cell(164,181)].join(' ');
  if ((s.units==='kg'?/\blbs?\b/i:/\bkg\b/i).test(massCells))
    throw Error('Conflicting weight units. Verify the original report and enter the values manually.');
  if (s.units==='lb') {
    for (const [k,label] of Object.entries(measurements)) if (label.endsWith('· kg') && s[k]!=null) s[k]=+(s[k]*.45359237).toFixed(2);
    if (/in/i.test(cell(355,513)) && s.waist) s.waist=+(s.waist*2.54).toFixed(1);
    else if (!/cm/i.test(cell(355,513))) s.waist=null;
  }
  return s;
}

export async function parsePDF(file, canvas) {
  if (file.size>10*1024*1024 || await file.slice(0,5).text()!=='%PDF-') throw Error('Choose an unlocked PDF under 10 MB.');
  const pdf = await import('./vendor/pdf.js');
  pdf.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.js',import.meta.url).href;
  const bytes = await file.arrayBuffer();
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  const task=pdf.getDocument({data:bytes,isEvalSupported:false,maxImageSize:8000000,stopAtErrors:true});
  const timeout=setTimeout(()=>task.destroy(),15000);
  try {
    const doc=await task.promise;
    if (doc.numPages>5) throw Error('Choose a single report of up to five pages.');
    const page=await doc.getPage(1), {width,height}=page.getViewport({scale:1});
    if (!(height/width>1.25 && height/width<1.55)) throw Error('Unsupported page shape. Use manual entry.');
    const {items}=await page.getTextContent();
    const viewport=page.getViewport({scale:1100/width});
    canvas.width=viewport.width; canvas.height=viewport.height;
    await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
    return {...extract(items,width,height),hash};
  } finally { clearTimeout(timeout); await task.destroy(); }
}
