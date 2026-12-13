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
test('תלונה דחופה ובלי טיוטה',()=>{const c=triage({text:'הכרטיסים חתוכים עקום',raw:{requestKind:e('complaint','חתוכים עקום')}});assert.ok(c.urgent);assert.equal(c.draft,null);assert.deepEqual([c.facts[0].label,c.facts[0].value],['הבעיה','חתוכים עקום']);assert.deepEqual(c.owners,['שירות'])});
test('סוג חסר או ציטוט מומצא עוברים לאדם בלי טיוטה',()=>{
 for(const raw of [{},null,{requestKind:e('change','מילים שלא נאמרו')}]){const c=triage({text:'אפשר כמות קטנה?',raw});assert.equal(c.draft,null);assert.deepEqual(c.owners,['בדיקה ידנית'])}
});
test('פנייה מעורבת מגיעה לשתי מחלקות',()=>{const c=triage({text:'טעות בעמוד 3. ותוסיפו עוד 50 עותקים',raw:{requestKind:e('change','ותוסיפו'),revisionPage:e(3,'בעמוד 3'),requestedQuantity:e(50,'50'),quantityKind:e('additional','תוסיפו עוד 50')}});assert.deepEqual(c.owners,['הפקה','גרפיקה'])});
test('הקדמה היא הפרש ולא שעה',()=>{const c=triage({text:'אפשר להקדים בשעתיים?',raw:{requestKind:e('change','להקדים'),deliveryTimeShift:e({direction:'earlier',minutes:120},'להקדים בשעתיים')}});assert.match(c.draft,/בשעתיים/);assert.ok(!c.facts.some(f=>f.label==='שעה'))});
test('הסימון לא נופל על חלק ממספר',()=>{const t='230 ועוד 30';assert.deepEqual(locate(t,'30'),[9,11]);assert.equal(locate(t,'"30"')[0],9)});
test('תוספת לאותו מוצר נשארת במסלול שינוי הכמות',()=>{
 const text='נא להוסיף עוד 24 פנקסים לאותה שורת פנקסים בהזמנה';
 const c=triage({text,raw:{requestKind:e('change','להוסיף עוד 24'),product:e('פנקסים','פנקסים'),requestedQuantity:e(24,'24'),quantityKind:e('additional','להוסיף עוד 24')}});
 assert.deepEqual(c.owners,['הפקה']);assert.match(c.draft,/להוסיף 24/);
 assert.ok(!c.facts.some(f=>f.label==='מוצר נוסף'||f.label==='כמות מהנוסף'));
});
test('פריט נפרד עובר למכירות בלי לעדכן את כמות המוצר המקורי',()=>{
 const text='בהזמנת הפנקסים נא לצרף גם 16 סימניות כפריט נפרד';
 const c=triage({text,raw:{requestKind:e('change','נא לצרף'),product:e('פנקסים','הפנקסים'),additionalProduct:e('סימניות','סימניות'),additionalProductQuantity:e(16,'16')}});
 assert.deepEqual(c.owners,['מכירות']);assert.match(c.draft,/להוסיף סימניות/);assert.equal(c.calc.length,0);
 assert.ok(c.facts.some(f=>f.label==='מוצר נוסף'));assert.ok(c.facts.some(f=>f.label==='כמות מהנוסף'));
});
test('השרת מגיש רק את נכסי מקרה הבוחן המורשים ובסוג התוכן הנכון',async()=>{
 const app=await startServer({provider:async()=>{throw Error('Unexpected model call');}});
 try{
  for(const [path,type] of [['case-study.html','text/html; charset=utf-8'],['fonts/rubik-hebrew.woff2','font/woff2'],['fonts/rubik-latin.woff2','font/woff2'],...['desktop','mixed','mobile-list','mobile-urgent'].map(name=>[`screenshots/${name}.png`,'image/png'])]){
   const res=await fetch(`${app.url}/${path}`);
   assert.equal(res.status,200,path);assert.equal(res.headers.get('content-type'),type,path);
   const body=Buffer.from(await res.arrayBuffer());assert.ok(body.length>0,path);
   if(type==='font/woff2')assert.equal(body.subarray(0,4).toString('ascii'),'wOF2',path);
   if(type==='image/png')assert.equal(body.subarray(0,8).toString('hex'),'89504e470d0a1a0a',path);
  }
  for(const path of ['start.ps1','server.mjs','fonts/','fonts/OFL-rubik.txt','screenshots/','screenshots/unknown.png']){
   const res=await fetch(`${app.url}/${path}`);assert.equal(res.status,404,path);await res.arrayBuffer();
  }
 }finally{await app.close()}
});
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
