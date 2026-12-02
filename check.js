global.window={};require(require('path').join(__dirname,'data.js'));const d=window.REF_DATA;
console.log(d.questions.length, d.glossary.length);
const errs=[];const ids=new Set();const cats=new Set(d.categories.map(c=>c.id));const per={};
const W=["foil","epee","sabre","all"];
const SOURCES=["模擬試験"];                       // source は任意。ある場合はこの値のみ
const CORE=["row-foil","row-sabre","epee","target","penalties","bout","commands"]; // 各8問以上が必要なカテゴリ
for(const q of d.questions){ if(ids.has(q.id))errs.push('dup '+q.id); ids.add(q.id);
 if(!cats.has(q.category))errs.push('cat '+q.id);
 if(!W.includes(q.weapon))errs.push('weapon '+q.id);
 if(![1,2,3].includes(q.level))errs.push('level '+q.id);
 if(!["choice","call","multi"].includes(q.type))errs.push('type '+q.id);
 if(!Array.isArray(q.choices)||q.choices.length<2||q.choices.length>8)errs.push('choices '+q.id);
 if(q.type==="multi"){
   if(!Array.isArray(q.answer)||q.answer.length<1||new Set(q.answer).size!==q.answer.length||q.answer.some(a=>!Number.isInteger(a)||a<0||a>=q.choices.length))errs.push('answer '+q.id);
 } else if(!Number.isInteger(q.answer)||q.answer<0||q.answer>=q.choices.length)errs.push('answer '+q.id);
 if(new Set(q.choices).size!==q.choices.length)errs.push('dupchoice '+q.id);
 for(const k of ["scenario","explanation"]) if(!q[k])errs.push(k+' '+q.id);
 if(typeof q.rule!=="string")errs.push('rule '+q.id);
 if("source" in q && !SOURCES.includes(q.source))errs.push('source '+q.id);
 if(q.source==="模擬試験" && q.type==="choice" && q.choices.length!==4)errs.push('mock4 '+q.id); // 模擬試験の単一選択は4択
 if(q.diagram){const A=["attack","parry","riposte","counter","line","remise","none"];
  if(!A.includes(q.diagram.left)||!A.includes(q.diagram.right)||typeof q.diagram.hitLeft!=="boolean"||typeof q.diagram.hitRight!=="boolean")errs.push('diag '+q.id);}
 per[q.category]=per[q.category]||{n:0,l:{},a:[0,0,0,0,0,0,0,0]};per[q.category].n++;per[q.category].l[q.level]=(per[q.category].l[q.level]||0)+1;
 for(const a of [].concat(q.answer)) if(Number.isInteger(a)) per[q.category].a[a]++;}
for(const c of cats){ if(!per[c]) errs.push('empty '+c); else if(CORE.includes(c)&&per[c].n<8)errs.push('few '+c); }
for(const p of d.penalties) if(!["yellow","red","black"].includes(p.card))errs.push('card');
for(const g of d.glossary) if(!g.term||!g.fr||!g.desc)errs.push('gloss');
console.log(JSON.stringify(per)); console.log(errs.length?errs:'OK');
