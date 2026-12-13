import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import './engine.js';import './triage.js';
import {startServer,FIELD_NAMES} from './server.mjs';
const {triage,locate}=globalThis.PrintTriage,e=(value,evidence)=>({value,evidence});
const reduce='האם אפשר להוריד 30 כוסות מההזמנה שלי של 230?';

test('הפחתה: 230 פחות 30, לעולם לא תוספת',()=>{
 const raw={requestKind:e('change','להוריד 30'),requestedQuantity:e(30,'30'),quantityKind:e('reduction','להוריד 30'),previousQuantity:e(230,'230')};
 const c=triage({text:reduce,raw});
 assert.equal(c.calc[0].value,'200');assert.deepEqual(c.owners,['הפקה']);assert.match(c.draft,/להפחית 30/);
 const bad=triage({text:reduce,raw:{...raw,quantityKind:e('additional','30')}});
 assert.ok(bad.ignored.includes('quantityKind'));assert.equal(bad.calc.length,0);assert.doesNotMatch(bad.draft,/להוסיף/);
});
test('הפחתה גדולה מההזמנה לא מחושבת',()=>assert.equal(triage({text:'להוריד 300 מ 230',raw:{requestKind:e('change','להוריד'),requestedQuantity:e(300,'300'),quantityKind:e('reduction','להוריד 300'),previousQuantity:e(230,'230')}}).calc.length,0));
test('תלונה דחופה ובלי טיוטה',()=>{const c=triage({text:'הכרטיסים חתוכים עקום',raw:{requestKind:e('complaint','חתוכים עקום')}});assert.ok(c.urgent);assert.equal(c.draft,null);assert.deepEqual(c.owners,['שירות'])});
test('סוג חסר או ציטוט מומצא עוברים לאדם בלי טיוטה',()=>{
 for(const raw of [{},null,{requestKind:e('change','מילים שלא נאמרו')}]){const c=triage({text:'אפשר כמות קטנה?',raw});assert.equal(c.draft,null);assert.deepEqual(c.owners,['בדיקה ידנית'])}
});
test('פנייה מעורבת מגיעה לשתי מחלקות',()=>{const c=triage({text:'טעות בעמוד 3. ותוסיפו עוד 50 עותקים',raw:{requestKind:e('change','ותוסיפו'),revisionPage:e(3,'בעמוד 3'),requestedQuantity:e(50,'50'),quantityKind:e('additional','תוסיפו עוד 50')}});assert.deepEqual(c.owners,['הפקה','גרפיקה'])});
test('הקדמה היא הפרש ולא שעה',()=>{const c=triage({text:'אפשר להקדים בשעתיים?',raw:{requestKind:e('change','להקדים'),deliveryTimeShift:e({direction:'earlier',minutes:120},'להקדים בשעתיים')}});assert.match(c.draft,/בשעתיים/);assert.ok(!c.facts.some(f=>f.label==='שעה'))});
test('הסימון לא נופל על חלק ממספר',()=>{const t='230 ועוד 30';assert.deepEqual(locate(t,'30'),[9,11]);assert.equal(locate(t,'"30"')[0],9)});
test('השרת: שדות זהים, רק קבצים מותרים, רק טקסט בדוי',async()=>{
 const app=await startServer({provider:async()=>Object.fromEntries(FIELD_NAMES.map(k=>[k,null]))});
 try{
  for(const [p,s] of [['/',200],['/engine.js',200],['/server.mjs',404],['/start.ps1',404],['/../x',404]])assert.equal((await fetch(app.url+p)).status,s,p);
  const post=b=>fetch(app.url+'/api/extract',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});
  assert.equal((await post({text:'x'})).status,400);assert.equal((await post({text:'x',fictional:true})).status,200);
 }finally{await app.close()}
});
test('ההקלטות: כל פרט שהתקבל מסומן בהודעה, ואין הבטחות בטיוטות',{skip:!existsSync(new URL('recordings.js',import.meta.url))&&'עוד לא הוקלט'},async()=>{
 await import('./recordings.js');
 for(const m of PRINT_RECORDINGS.items)for(const raw of m.runs){const c=triage({text:m.text,raw});
  for(const f of c.facts)assert.ok(f.range,`${m.id}: ${f.label}`);
  if(c.draft)assert.doesNotMatch(c.draft,/מאשרים את|אושר|יש במלאי|₪/,m.id);}
});
