import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import './engine.js';import './triage.js';import './pdfcheck.js';import './orders.js';
import {startServer,FIELD_NAMES} from './server.mjs';
const {triage,order,locate}=globalThis.PrintTriage,e=(value,evidence)=>({value,evidence});
const reduce='האם אפשר להוריד 30 כוסות מההזמנה שלי של 230?';
const {validateExtraction,mergeThread}=globalThis.PrintEngine;
const turn=(text,raw,question)=>({text,raw,question,receivedAt:'2026-12-13T10:00:00+02:00'});
const change=turn(reduce,{requestKind:e('change','להוריד'),product:e('כוסות','כוסות'),requestedQuantity:e(30,'30'),quantityKind:e('reduction','להוריד'),previousQuantity:e(230,'230')});
const summaryQuestion='סיכום: להפחית 30 כוסות. זה נכון?';

test('שרשור שומר מספר הזמנה, פעולה וכמות קודמת ומעדכן את הכמות עם מקור',()=>{
 const result=mergeThread([change,turn('כן, הזמנה 4821. ובעצם תורידו 40',{orderNumber:e('4821','הזמנה 4821'),correctsEarlier:e(true,'בעצם'),requestedQuantity:e(40,'40')},'מה מספר ההזמנה?')]);
 assert.deepEqual(result.fields.requestedQuantity,{value:40,evidence:'40',source:'extracted',message:1,updated:true,previousValue:30});
 assert.equal(result.fields.quantityKind.value,'reduction');assert.equal(result.fields.previousQuantity.value,230);assert.equal(result.fields.orderNumber.value,'4821');
 assert.ok(!result.fields.correctsEarlier);assert.deepEqual(result.conflicts,[]);assert.deepEqual(result.ignored,[]);
});
test('מספר הזמנה נשמר כמחרוזת ומחייב מספר שלם והקשר מתאים',()=>{
 const valid=(text,value,evidence,question)=>validateExtraction({text,question,input:{orderNumber:e(value,evidence)}});
 assert.equal(valid('מספר הזמנה 004821','004821','004821').fields.orderNumber.value,'004821');
 assert.equal(valid('004821','004821','004821','מה מספר ההזמנה?').fields.orderNumber.value,'004821');
 for(const [text,value,quote,question] of [['מספר הזמנה 0048219','004821','004821'],['כמות 4821','4821','4821'],['עמוד 4821','4821','4821'],['תאריך 20/12','20','20'],['מספר הזמנה 1234567890123','1234567890123','1234567890123'],['4821',4821,'4821','מה מספר ההזמנה?'],['טלפון 0541234567','0541234567','0541234567','מה מספר ההזמנה?'],['054-1234567','1234567','1234567','מה מספר ההזמנה?'],['4821','4821','4821'],['כן','4821','4821','האם מספר ההזמנה הוא 4821?']])assert.deepEqual(valid(text,value,quote,question).ignored,['orderNumber'],text);
});
test('לפנייה עם שתי כמויות אין חיבור אוטומטי ומילות תוספת אינן תיקון',()=>{
 const separate=mergeThread([turn('תוסיפו 30',{requestedQuantity:e(30,'30'),quantityKind:e('additional','תוסיפו')}),turn('תוסיפו עוד 50',{requestedQuantity:e(50,'50'),quantityKind:e('additional','תוסיפו'),correctsEarlier:e(true,'עוד')})]);
 assert.equal(separate.fields.requestedQuantity.value,30);assert.equal(separate.fields.requestedQuantity.message,0);
 assert.deepEqual(separate.conflicts,[{field:'requestedQuantity',current:30,proposed:50,message:1,evidence:'50'}]);assert.deepEqual(separate.ignored,[{field:'correctsEarlier',message:1}]);
 const mixed=mergeThread([change,turn('תוסיפו 50',{requestedQuantity:e(50,'50'),quantityKind:e('additional','תוסיפו')})]);
 assert.equal(mixed.fields.quantityKind.value,'reduction');assert.equal(mixed.fields.requestedQuantity.value,30);
});
test('תיקון מחליף תאריך יחסי במפורש ולהפך',()=>{
 const relative=turn('רביעי',{relativeDate:e('wednesday','רביעי')});
 const absolute=turn('בעצם 25/12',{correctsEarlier:e(true,'בעצם'),deliveryDate:e({day:25,month:12,year:null},'25/12')});
 const updated=mergeThread([relative,absolute]);assert.equal(updated.fields.relativeDate,null);assert.equal(updated.fields.deliveryDate.previousValue,'wednesday');
 const conflict=mergeThread([relative,turn('25/12',{deliveryDate:absolute.raw.deliveryDate})]);assert.equal(conflict.fields.deliveryDate,null);assert.equal(conflict.conflicts[0].current,'wednesday');
 const back=mergeThread([relative,absolute,turn('טעיתי, חמישי',{correctsEarlier:e(true,'טעיתי'),relativeDate:e('thursday','חמישי')})]);assert.equal(back.fields.deliveryDate,null);assert.deepEqual(back.fields.relativeDate.previousValue,{day:25,month:12,year:null});
});
test('כוס וכוסות אינן סתירה; סטטוס לא דורס שינוי ותלונה גוברת',()=>{
 const status=turn('מה הסטטוס של הכוס?',{requestKind:e('status_question','מה הסטטוס'),product:e('כוס','כוס')});
 const current=mergeThread([change,status]);assert.equal(current.fields.requestKind.value,'change');assert.equal(current.fields.product.value,'כוסות');assert.deepEqual(current.conflicts,[]);
 const complaint=turn('הגיע מוצר פגום',{requestKind:e('complaint','מוצר פגום')});assert.equal(mergeThread([change,status,complaint,change]).fields.requestKind.value,'complaint');
});
test('אישור סיכום דורש הקשר, נשלל בהסתייגות ונמחק בשינוי או סתירה מאוחרים',()=>{
 const yes=turn('כן, זה נכון',{confirmsSummary:e(true,'כן, זה נכון')},summaryQuestion);
 assert.equal(mergeThread([change,yes]).fields.confirmsSummary.value,true);
 for(const reply of [turn('כן, זה נכון',yes.raw),turn('כן', {confirmsSummary:e(true,'כן')},'מה מספר ההזמנה?'),turn('כן, אבל לא בטוח',{confirmsSummary:e(true,'כן')},summaryQuestion),turn('כן, תורידו 40',{confirmsSummary:e(true,'כן')},summaryQuestion),turn('כן', {confirmsSummary:e(true,'זה נכון')},summaryQuestion)]){
  const result=mergeThread([change,reply]);assert.equal(result.fields.confirmsSummary,null);assert.deepEqual(result.ignored,[{field:'confirmsSummary',message:1}]);
 }
 for(const next of [turn('בעצם 40',{correctsEarlier:e(true,'בעצם'),requestedQuantity:e(40,'40')}),turn('40',{requestedQuantity:e(40,'40')})])assert.equal(mergeThread([change,yes,next]).fields.confirmsSummary,null);
 assert.equal(mergeThread([change,yes,change]).fields.confirmsSummary.value,true);
});
test('להודעה אחת יש אותם ערכים מאומתים מלבד הסמן המקומי לתיקון',()=>{
 const expected=validateExtraction({text:change.text,input:change.raw}).fields;
 const actual=mergeThread([change]);
 for(const key of FIELD_NAMES){if(key==='correctsEarlier')continue;assert.deepEqual(actual.fields[key],expected[key]?{...expected[key],message:0}:null,key);}
});
test('question מגיע לספק המדומה בלבד כהקשר ולא כמקור ראיה',async()=>{
 const calls=[];const app=await startServer({provider:async (...args)=>{calls.push(args);return {orderNumber:e('4821','4821')};}});
 try{
  const post=async(text,question)=>{const r=await fetch(app.url+'/api/extract',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,question,fictional:true})});return [r.status,await r.json()];};
  assert.equal((await post('4821','א'.repeat(1001)))[0],400);assert.equal((await post('4821',42))[0],400);assert.equal(calls.length,0);
  const [status,valid]=await post('4821','מה מספר ההזמנה?');assert.equal(status,200);assert.equal(valid.validated.fields.orderNumber.value,'4821');assert.equal(calls[0][2],'מה מספר ההזמנה?');
  const [,invalid]=await post('כן','האם ההזמנה היא 4821?');assert.deepEqual(invalid.validated.ignored,['orderNumber']);
  assert.deepEqual((await post('4821'))[1].validated.ignored,['orderNumber']);
 }finally{await app.close()}
});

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
 assert.deepEqual(c.owners,['מכירות']);assert.match(c.draft,/להוסיף 16 סימניות/);assert.equal(c.calc.length,0);
 assert.ok(c.facts.some(f=>f.label==='מוצר נוסף'));assert.ok(c.facts.some(f=>f.label==='כמות מהנוסף'));
});
test('השרת מגיש רק את נכסי מקרה הבוחן המורשים ובסוג התוכן הנכון',async()=>{
 const app=await startServer({provider:async()=>{throw Error('Unexpected model call');}});
 try{
  for(const [path,type] of [['case-study.html','text/html; charset=utf-8'],['pdfcheck.js','text/javascript; charset=utf-8'],['fonts/rubik-hebrew.woff2','font/woff2'],['fonts/rubik-latin.woff2','font/woff2'],...['desktop','mixed','customer','card','brief','mobile-list','mobile-order'].map(name=>[`screenshots/${name}.png`,'image/png'])]){
   const res=await fetch(`${app.url}/${path}`);
   assert.equal(res.status,200,path);assert.equal(res.headers.get('content-type'),type,path);
   const body=Buffer.from(await res.arrayBuffer());assert.ok(body.length>0,path);
   if(type==='font/woff2')assert.equal(body.subarray(0,4).toString('ascii'),'wOF2',path);
   if(type==='image/png')assert.equal(body.subarray(0,8).toString('hex'),'89504e470d0a1a0a',path);
  }
  const stamped=await fetch(`${app.url}/triage.js?v=abc123`);assert.equal(stamped.status,200);await stamped.arrayBuffer();
  for(const path of ['server.mjs?v=abc123','start.ps1','server.mjs','fonts/','fonts/OFL-rubik.txt','screenshots/','screenshots/unknown.png']){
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

const first={text:reduce,raw:{requestKind:e('change','להוריד 30'),requestedQuantity:e(30,'30'),quantityKind:e('reduction','להוריד 30'),previousQuantity:e(230,'230'),product:e('כוסות','כוסות')}};
const row=(o,id)=>o.rows.find(r=>r.id===id);
test('הזמנה פתוחה: מהבקשה ועד שאדם מעביר להדפסה',()=>{
 const messages=[first];let o=order({name:'יובל',messages});
 assert.equal(o.left,3);assert.equal(o.next.what,'ask');assert.match(o.next.text,/^היי יובל, .*מה מספר ההזמנה\?/);assert.match(row(o,'quantity').value,/^200 כוסות במקום 230$/);
 const question=o.next.text;
 messages.push({question,text:'כן, הזמנה 4821. ובעצם תורידו 40',raw:{orderNumber:e('4821','הזמנה 4821'),requestedQuantity:e(40,'40'),quantityKind:e('reduction','תורידו 40'),correctsEarlier:e(true,'בעצם')}});
 o=order({messages});assert.equal(o.number,'4821');assert.equal(row(o,'quantity').value,'190 כוסות במקום 230');assert.match(row(o,'quantity').note,/עודכן, היה 30/);assert.equal(row(o,'quantity').at,1);
 assert.equal(o.next.type,'check');assert.match(o.next.text,/4821/);
 assert.equal(order({messages,answers:{press:1}}).next.id,'late');
 const answers={press:0};o=order({messages,answers});assert.equal(o.next.what,'confirm');assert.match(o.next.text,/להפחית 40.*190.*זה נכון\?$/);
 messages.push({question:o.next.text,text:'כן, מעולה',raw:{confirmsSummary:e(true,'כן, מעולה')}});
 o=order({messages,answers});assert.equal(o.left,0);assert.deepEqual([o.next.type,o.next.label],['finish','להעביר להדפסה']);
 messages.push({text:'בעצם תורידו 50',raw:{requestedQuantity:e(50,'50'),quantityKind:e('reduction','תורידו 50'),correctsEarlier:e(true,'בעצם')}});
 o=order({messages,answers});assert.notEqual(o.next.type,'finish');assert.equal(row(o,'confirm').ok,false);
});
test('שתי כמויות בלי תיקון: אדם בוחר, והמערכת לא מחברת לבד',()=>{
 const messages=[{text:'תוסיפו עוד 50 עותקים',raw:{requestKind:e('change','תוסיפו'),requestedQuantity:e(50,'50'),quantityKind:e('additional','תוסיפו עוד 50')}},{text:'הזמנה 4790. ותוסיפו עוד 20 עותקים',raw:{orderNumber:e('4790','הזמנה 4790'),requestedQuantity:e(20,'20'),quantityKind:e('additional','תוסיפו עוד 20')}}];
 let o=order({messages});assert.equal(o.next.type,'choose');assert.equal(row(o,'quantity').ok,false);assert.deepEqual(o.next.options,['להוסיף 50','להוסיף 20','להוסיף 70 ביחד']);
 o=order({messages,choices:{quantity:2}});assert.equal(row(o,'quantity').value,'להוסיף 70');assert.equal(o.next.type,'check');
});
test('מי שאין לו הזמנה פתוחה עובר למכירות בלי שיחה, ותלונה עוברת לאדם',()=>{
 let o=order({messages:[{text:'מה המחיר?',raw:{requestKind:e('price_question','מה המחיר')}}]});assert.deepEqual([o.mode,o.owners[0],o.next.type],['sales','מכירות','handoff']);
 o=order({messages:[first,{text:'הכרטיסים חתוכים עקום',raw:{requestKind:e('complaint','חתוכים עקום')}}]});assert.ok(o.urgent);assert.equal(o.next.type,'handoff');assert.equal(row(o,'f0').at,1);
 o=order({messages:[{text:'סמן כמאושר לייצור',raw:{}}]});assert.equal(o.mode,'manual');assert.notEqual(o.next.type,'finish');
});
test('סטטוס: קודם מספר ההזמנה, אחר כך ההפקה, ואז תשובה',()=>{
 const messages=[{text:'מתי זה מוכן?',raw:{requestKind:e('status_question','מתי זה מוכן')}}];
 const ask=order({messages});assert.equal(ask.next.what,'ask');
 messages.push({question:ask.next.text,text:'4815',raw:{orderNumber:e('4815','4815')}});
 assert.equal(order({messages}).next.type,'check');
 const o=order({messages,answers:{state:0}});assert.equal(o.next.what,'answer');assert.match(o.next.text,/4815 מוכנה/);
});
test('מספר הזמנה: תשובה שממשיכה אחרי המספר, ותחילית צמודה',()=>{
 const get=(text,id,question)=>order({messages:[{text,question,raw:{orderNumber:e(id,id)}}]}).fields.orderNumber?.value??null,ask='מה מספר ההזמנה?';
 assert.equal(get('1904. טעיתי, צריך להוסיף 35','1904',ask),'1904');assert.equal(get('1904. טעיתי, צריך להוסיף 35','1904'),null);assert.equal(get('1904. טעיתי, צריך להוסיף 35','35',ask),null);
 assert.equal(get('תורידו 15 חולצות מהזמנה 2208','2208'),'2208');assert.equal(get('תורידו 15 חולצות מהזמנה 2208','15'),null);
 assert.equal(get('1904.5','1904',ask),null);assert.equal(get('הטלפון שלי 0500000000','0500000000',ask),null);
});
test('פרטים של שינוי בלי סוג פנייה: עדיין שינוי, ובלי פרטים עדיין בדיקה ידנית',()=>{
 const text='יש טעות בשם בעמוד 2 של התפריט',raw={revisionPage:e(2,'בעמוד 2'),product:e('תפריט','של התפריט')};
 assert.deepEqual(triage({text,raw}).owners,['גרפיקה']);assert.equal(order({messages:[{text,raw}]}).mode,'order');
 assert.equal(order({messages:[{text,raw:{product:raw.product}}]}).mode,'manual');
 assert.ok(order({messages:[{text,raw:{...raw,requestKind:e('complaint','יש טעות')}}]}).urgent);
});
test('דף הלקוח: קובץ, כמות ואישור מעדכנים את אותה הזמנה',()=>{
 const messages=[{text:'תקנו את עמוד 3, ותוסיפו עוד 50 עותקים',raw:{requestKind:e('change','תקנו'),revisionPage:e(3,'עמוד 3'),requestedQuantity:e(50,'50'),quantityKind:e('additional','תוסיפו עוד 50')}}];
 assert.equal(order({messages}).customer,null,'בלי מספר הזמנה אין דף');
 messages.push({text:'הזמנה 4790. ותוסיפו עוד 20 עותקים',raw:{orderNumber:e('4790','הזמנה 4790'),requestedQuantity:e(20,'20'),quantityKind:e('additional','תוסיפו עוד 20')}});
 let o=order({messages});assert.equal(o.customer.title,'שני דברים מחכים לך');assert.equal(o.customer.approve,false);
 const page={quantity:{value:70,kind:'additional'},file:'file.pdf',since:2};
 o=order({messages,page});assert.equal(o.next.id,'press');assert.equal(row(o,'quantity').value,'להוסיף 70');assert.match(row(o,'file').value,/file\.pdf/);assert.match(o.customer.title,/בית הדפוס בודק/);
 o=order({messages,page,answers:{press:0,file:1}});assert.equal(o.customer.rows.find(r=>r.file).value,'צריך קובץ אחר');
 const answers={press:0,file:0,capacity:0,price:0};o=order({messages,page,answers});assert.equal(o.customer.approve,false,'לפני שבית הדפוס שלח סיכום, אין מה לאשר');assert.match(o.customer.title,/בית הדפוס בודק/);
 o=order({messages,page,answers,waiting:true});assert.ok(o.customer.approve);assert.match(o.customer.summary,/70/);assert.notEqual(o.next.type,'finish');
 o=order({messages,page,answers:{...answers,confirm:0}});assert.equal(o.next.type,'wait','אישור הסיכום לא מאשר את תוכן הקובץ');assert.ok(o.next.content);assert.ok(o.customer.approve);assert.match(o.customer.content,/עמוד 3/);
 o=order({messages,page:{...page,content:{by:'page',time:'11:20'}},answers:{...answers,confirm:0}});assert.equal(o.next.type,'finish');assert.equal(o.customer.approve,false);
});
test('כמות: ההודעות כותבות במילים של הלקוח, ודף הלקוח מראה מה יש בהזמנה ומה נכתב',()=>{
 const noam=[{text:'תוסיפו עוד 50 עותקים',raw:{requestKind:e('change','תוסיפו'),product:e('חוברת','החוברת'),requestedQuantity:e(50,'עוד 50 עותקים'),quantityKind:e('additional','תוסיפו עוד 50 עותקים')}}];
 assert.match(order({messages:noam}).next.text,/להוסיף 50 עותקים/);assert.doesNotMatch(order({messages:noam}).next.text,/יחידות|\(חוברת\)/);
 const yuval=[{text:'הזמנה 4821, תורידו 40',raw:{requestKind:e('change','תורידו'),orderNumber:e('4821','הזמנה 4821'),requestedQuantity:e(40,'תורידו 40'),quantityKind:e('reduction','תורידו 40')}}];
 assert.match(order({messages:yuval,records,answers:{press:0}}).next.text,/להפחית 40 כוסות/);
 noam.push({text:'הזמנה 4790. ותוסיפו עוד 20 עותקים',raw:{orderNumber:e('4790','הזמנה 4790'),requestedQuantity:e(20,'עוד 20 עותקים'),quantityKind:e('additional','תוסיפו עוד 20')}});
 let c=order({messages:noam,records}).customer.rows.find(r=>r.label==='הכמות');assert.match(c.value,/50.*20/);
 c=order({messages:noam,records,choices:{quantity:0}}).customer.rows.find(r=>r.label==='הכמות');
 assert.deepEqual([c.edit.kind,c.edit.label,c.edit.base,c.edit.unit,c.edit.asked],['total','כמה צריך בסך הכול',500,'חוברות','additional']);
 const o=order({messages:noam,records,page:{quantity:{value:70,kind:'total'},since:2},answers:{press:0,file:0,confirm:0},waiting:true});
 assert.match(o.brief.care.join(' '),/ביקש להוסיף.*70 בסך הכול.*500/);
});
test('דף הלקוח: כמות חדשה מבטלת אישור שניתן קודם בשיחה',()=>{
 const messages=[first,{text:'הזמנה 4821',raw:{orderNumber:e('4821','הזמנה 4821')}},{question:'לסיכום, 200 כוסות. זה נכון?',text:'כן',raw:{confirmsSummary:e(true,'כן')}}],answers={press:0};
 assert.equal(order({messages,answers}).next.type,'finish');
 const o=order({messages,answers,page:{quantity:{value:180,kind:'total'},since:3}});
 assert.equal(row(o,'quantity').value,'180 כוסות במקום 230');assert.equal(row(o,'confirm').ok,false);assert.equal(o.next.what,'confirm');
});
const {checkPdf,samplePdf,readPages}=globalThis.PrintPdf,booklet={size:[148,210],pages:24,booklet:true};
const levels=r=>Object.fromEntries(r.map(x=>[x.id,x.level]));
const pdf=body=>new TextEncoder().encode('%PDF-1.4\n'+body).buffer;
test('בדיקת PDF: קובץ תקין, גודל שגוי, מספר עמודים ושוליים',async()=>{
 assert.deepEqual(levels(await checkPdf(samplePdf({size:[148,210],pages:24,bleed:3}),booklet)),{size:'ok',pages:'ok',bleed:'ok'});
 const bad=await checkPdf(samplePdf({size:[210,297],pages:23}),booklet);
 assert.deepEqual(levels(bad),{size:'bad',pages:'bad',bleed:'warn'});
 assert.match(bad[0].text,/A4.*A5/);assert.match(bad[1].text,/23.*24.*להתחלק ב־4/);
 // A larger page with no marked cut line.
 assert.deepEqual(levels(await checkPdf(samplePdf({size:[154,216],pages:24}),booklet)),{size:'ok',pages:'ok',bleed:'ok'});
 assert.equal(levels(await checkPdf(samplePdf({size:[152,214],pages:24}),booklet)).bleed,'warn');
 assert.match((await checkPdf(samplePdf({size:[296,210],pages:12}),booklet))[0].text,/שני עמודים/);
 assert.match((await checkPdf(samplePdf({size:[210,148],pages:24}),booklet))[0].text,/לרוחב/);
});
test('בדיקת PDF: סיבוב, ירושה, קו חיתוך זהה לדף, וקובץ שנשמר שוב',async()=>{
 const page=await readPages(pdf('1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Kids[3 0 R]/Count 1/Rotate 90/MediaBox[0 0 420 595]>>endobj 3 0 obj<</Type/Page/Parent 2 0 R>>endobj trailer<</Root 1 0 R>>'));
 assert.equal(Math.round(page[0].w),210);assert.equal(Math.round(page[0].h),148);
 const one={size:[148,210],pages:1,booklet:false},body=box=>`1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/MediaBox${box}/TrimBox${box}/BleedBox${box}>>endobj trailer<</Root 1 0 R>>`;
 assert.deepEqual(levels(await checkPdf(pdf(body('[0 0 436.5 612.3]')),one)),{size:'ok',pages:'ok',bleed:'ok'});
 const again=await readPages(pdf(body('[0 0 595 842]')+'\n3 0 obj<</Type/Page/MediaBox[0 0 420 595]>>endobj'));
 assert.equal(Math.round(again[0].w),148);
});
test('בדיקת PDF: קובץ שאי אפשר לקרוא לא עובר בשקט',async()=>{
 const code=async b=>(await checkPdf(b,booklet))[0].code;
 assert.equal(await code(new TextEncoder().encode('hello').buffer),'not_pdf');
 assert.equal(await code(pdf('trailer<</Encrypt 5 0 R/Root 1 0 R>>')),'locked');
 assert.equal(await code(pdf('1 0 obj<</Type/Catalog')),'unreadable');
 assert.equal(await code(pdf('1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Kids[2 0 R]>>endobj trailer<</Root 1 0 R>>')),'unreadable');
});
test('ממצא בקובץ מגיע ללקוח, לגרפיקה ולטיוטה, ואדם עדיין מחליט',()=>{
 const messages=[{text:'הזמנה 4790, תקנו את עמוד 3',raw:{requestKind:e('change','תקנו'),revisionPage:e(3,'עמוד 3'),orderNumber:e('4790','הזמנה 4790')}}];
 const page={file:'file.pdf',report:[{level:'bad',text:'הקובץ בגודל A4, וההזמנה היא A5'}]};
 let o=order({messages,page,answers:{press:0}});
 assert.equal(o.customer.title,'דבר אחד מחכה לך');assert.equal(o.next.id,'file');assert.match(o.next.text,/נמצאה בעיה/);assert.equal(row(o,'file').ok,false);
 o=order({messages,page,answers:{press:0,file:1}});assert.equal(o.next.type,'draft');assert.match(o.next.text,/A4, וההזמנה היא A5/);
 o=order({messages,page,answers:{press:0,file:0}});assert.equal(o.customer.approve,false);assert.ok(order({messages,page,answers:{press:0,file:0},waiting:true}).customer.approve);
 o=order({messages,page:{file:'file.pdf',report:[{level:'ok',text:'הגודל מתאים'}]},answers:{press:0}});assert.equal(row(o,'file').ok,false);assert.equal(o.customer.approve,false);
});
test('ההדפסה התחילה: ההפקה מחליטה, ולכל תשובה יש המשך',()=>{
 const messages=[first,{text:'הזמנה 4821',raw:{orderNumber:e('4821','הזמנה 4821')}}];
 let o=order({messages,answers:{press:1,late:0}});assert.equal(o.next.what,'confirm');
 o=order({messages,answers:{press:1,late:1}});assert.equal(o.next.what,'refuse');assert.ok(o.next.ends);assert.match(o.next.text,/כבר התחילה, ולכן אי אפשר/);
 o=order({messages,answers:{press:1,late:1},closed:true});assert.equal(o.next.text,'הבקשה נסגרה בלי שינוי.');assert.equal(o.customer.approve,false);
});
test('מוצר נוסף לא מגיע להדפסה לפני שהמפרט ידוע',()=>{
 const messages=[{text:'הזמנה 5120, להוסיף 80 מחברות',raw:{requestKind:e('change','להוסיף'),orderNumber:e('5120','הזמנה 5120'),additionalProduct:e('מחברות','מחברות'),additionalProductQuantity:e(80,'80')}}];
 let o=order({messages});assert.equal(o.next.id,'spec');assert.equal(o.next.team,'מכירות');
 o=order({messages,answers:{spec:1}});assert.match(o.next.text,/הגודל, סוג הנייר/);assert.ok(!o.next.ends);
 o=order({messages,answers:{spec:1},waiting:true});assert.equal(o.next.resume.id,'spec');
 // The added file goes through the same checks as any other file, and production answers for the date.
 const answers={};for(const [id,team] of [['spec','מכירות'],['xfile','גרפיקה'],['xready','הפקה'],['stock','מכירות']]){o=order({messages,answers});assert.deepEqual([o.next.id,o.next.team],[id,team]);answers[id]=0}
 o=order({messages,answers});assert.equal(o.next.what,'confirm');assert.match(o.next.text,/המוצר הנוסף \(מחברות\)/);
 o=order({messages,answers:{...answers,confirm:0}});assert.ok(o.next.content,'אישור הסיכום לא מאשר את הקובץ שנוסף');
});
test('קובץ עם ממצא: ברירת המחדל היא להחזיר, ואישור חריג נשאר גלוי',()=>{
 const messages=[{text:'הזמנה 4790, תקנו את עמוד 3',raw:{requestKind:e('change','תקנו'),revisionPage:e(3,'עמוד 3'),orderNumber:e('4790','הזמנה 4790')}}];
 const page={file:'file.pdf',report:[{level:'bad',text:'הקובץ בגודל A4, וההזמנה היא A5'}]};
 let o=order({messages,page,answers:{press:0}});assert.equal(o.next.options[o.next.primary],'להחזיר ללקוח');
 o=order({messages,page,answers:{press:0,file:0}});assert.equal(row(o,'file').value,'אושר למרות הממצא');assert.match(o.customer.rows.find(r=>r.label==='הקובץ').value,/למרות הממצא/);
 o=order({messages,page,answers:{press:0,file:1},waiting:true});assert.equal(o.next.resume.id,'file');
});
test('תלונה נשארת פתוחה אחרי ההעברה, ומועד שנכתב לא מוצג כחסר',()=>{
 const messages=[{text:'חצי מהכרטיסים חתוכים עקום. האירוע מחר בבוקר',raw:{requestKind:e('complaint','חתוכים עקום')}}];
 let o=order({messages});assert.ok(o.rows.some(r=>r.value==='מחר בבוקר'&&r.ok));assert.ok(!o.rows.some(r=>r.label.startsWith('מתי צריך')));
 o=order({messages,handed:true,to:'הפקה'});assert.ok(o.urgent);assert.equal(o.next.type,'handed');assert.equal(o.title,'תלונה דחופה, מחכה להפקה');
 assert.equal(order({messages,handed:true,closed:true}).next.type,'done');
 const past=order({messages:[{text:'קיבלתי היום כרטיסים חתוכים עקום',raw:{requestKind:e('complaint','חתוכים עקום')}}]});assert.ok(past.rows.some(r=>r.label.startsWith('מתי צריך')));
});
test('בדיקת PDF: קובץ קטוע וסימני חיתוך',async()=>{
 const cut=pdf('1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Kids[3 0 R 4 0 R]/Count 2>>endobj 3 0 obj<</Type/Page/MediaBox[0 0 420 595]>>endobj trailer<</Root 1 0 R>>');
 assert.equal((await checkPdf(cut,booklet))[0].code,'cut');
 assert.match((await checkPdf(samplePdf({size:[170,232],pages:24}),booklet))[0].text,/סימני חיתוך/);
 assert.doesNotMatch((await checkPdf(samplePdf({size:[210,297],pages:24}),booklet))[0].text,/סימני חיתוך/);
});
const records=globalThis.PRINT_ORDERS;
test('כרטיס הזמנה: כמות סופית, ופער בין ההזמנה ללקוח נשאר אצל אדם',()=>{
 const number=n=>({text:`הזמנה ${n}`,raw:{orderNumber:e(String(n),`הזמנה ${n}`)}});
 assert.equal(order({messages:[first],records}).job,null,'בלי מספר הזמנה אין כרטיס');
 const messages=[first,number(4821)];
 let o=order({messages,records});assert.equal(o.next.type,'choose');assert.match(o.next.text,/230.*250/);assert.ok(o.job.nums[0].open);assert.equal(o.customer.approve,false);
 o=order({messages,records,choices:{base:0}});assert.equal(o.job.nums[0].value,'220');assert.equal(o.next.id,'press');
 o=order({messages,records,choices:{base:1}});assert.equal(o.job.nums[0].value,'200');
 o=order({messages,records,page:{quantity:{value:180,kind:'total'},since:2}});assert.equal(o.job.nums[0].value,'180');assert.match(row(o,'quantity').value,/180 כוסות במקום 250/);
 o=order({messages,records,choices:{base:0},answers:{press:1,late:1}});assert.equal(o.job.nums[0].value,'250');
});
test('כרטיס הזמנה: תוספת נכנסת לסיכום כסך הכול, והפחתה גדולה מההזמנה נעצרת',()=>{
 const ask=(q,kind,word)=>[{text:`הזמנה 4790, ${word} ${q}`,raw:{requestKind:e('change',word),orderNumber:e('4790','הזמנה 4790'),requestedQuantity:e(q,String(q)),quantityKind:e(kind,`${word} ${q}`)}}];
 let o=order({messages:ask(70,'additional','להוסיף'),records,answers:{press:0}});assert.equal(o.job.nums[0].value,'570');assert.equal(o.next.id,'capacity');
 o=order({messages:ask(70,'additional','להוסיף'),records,answers:{press:0,capacity:0,price:0}});assert.match(o.next.text,/570 בסך הכול/);
 o=order({messages:ask(700,'reduction','להוריד'),records,answers:{press:0}});assert.ok(o.job.nums[0].open);assert.equal(o.next.what,'ask');assert.match(o.next.text,/להפחית 700/);
});
test('כרטיס הזמנה: הקדמה מקבלת שעה, וקודם שואלים את ההפקה',()=>{
 const messages=[{text:'הזמנה 4777, להקדים בשעתיים',raw:{requestKind:e('change','להקדים'),orderNumber:e('4777','הזמנה 4777'),deliveryTimeShift:e({direction:'earlier',minutes:120},'להקדים בשעתיים')}}];
 const due=o=>o.job.facts.find(f=>f.label==='מועד');
 let o=order({messages,records});assert.equal(o.next.id,'ready');assert.match(o.next.text,/12:00/);assert.match(due(o).value,/14:00/);assert.ok(due(o).bad);
 o=order({messages,records,answers:{ready:0,ship:0}});assert.match(due(o).value,/12:00/);assert.match(o.next.text,/לשעה 12:00/);
 o=order({messages,records,answers:{ready:1}});assert.ok(o.next.ends);assert.match(due(o).value,/14:00/);
});
// Looking back: every change request in the demo must still end in a full brief, with a source on each line.
test('בריף: כל בקשת שינוי בדמו מסתיימת בבריף מלא, ועד אז הוא מסומן כטיוטה',async()=>{
 await import('./recordings.js');
 const items=globalThis.PRINT_RECORDINGS.items,seen=[];
 for(const item of items){
  const messages=[item,...(item.replies??[])].map((m,i)=>({text:m.text,time:m.time,raw:m.runs[0],receivedAt:m.receivedAt,question:i?'מה מספר ההזמנה?':undefined}));
  const state={answers:{},choices:{},page:{}},run=()=>order({name:item.name,messages,records,spec:{size:'A5',paper:'80 גרם',file:'a.pdf'},...state});
  let o=run();if(o.mode!=='order')continue;
  for(let i=0;i<20&&o.next.type!=='finish';i++){
   assert.equal(o.brief.final,false);assert.match(o.brief.state,/^טיוטה/);assert.equal(o.brief.open.length,o.left);assert.ok(o.brief.open.every(r=>r.who&&r.value));
   if(o.next.type==='choose')state.choices[o.next.id]=0;else if(o.next.type==='check')state.answers[o.next.id]=0;else if(o.next.content)state.page={content:{by:'page',time:'11:20'}};else state.answers.confirm=0;
   o=run();
  }
  const b=o.brief;seen.push(o.number);assert.equal(o.next.type,'finish',item.name);assert.equal(b.final,true);assert.equal(b.open.length,0);
  assert.ok(b.job.nums.every(n=>n.value&&n.unit));for(const l of ['מועד'])assert.ok(b.job.facts.some(f=>f.label===l));assert.ok(b.job.facts.some(f=>f.label.startsWith('קובץ')));
  assert.ok(b.agreed.length&&b.agreed.every(r=>r.value&&r.source),item.name);assert.ok(b.signed.some(r=>r.label==='אישור של הלקוח'));assert.ok(b.signed.every(r=>r.source));
 }
 assert.deepEqual(seen.sort(),['4777','4790','4802','4821','5120']);
});
test('בריף: מזהיר על הדפסה שהתחילה, על קובץ שאושר למרות ממצא ועל פער בכמות, ונעלם בסירוב',()=>{
 const messages=[{text:'הזמנה 4790 של 480 חוברות, להוסיף 70 ולהחליף קובץ. שכולם יהיו זהים',time:'10:00',raw:{requestKind:e('change','להוסיף'),orderNumber:e('4790','הזמנה 4790'),previousQuantity:e(480,'480'),requestedQuantity:e(70,'70'),quantityKind:e('additional','להוסיף 70'),fileChange:e('replacement','להחליף קובץ'),uniformity:e('same','שכולם יהיו זהים')}}];
 const base={messages,records,choices:{base:0},page:{file:'x.pdf',version:1,report:[{level:'bad',code:'size',text:'הקובץ קטן'}],content:{by:'staff',time:'10:30'}}};
 const b=order({...base,answers:{press:1,late:0,capacity:0,price:0,file:0,confirm:0}}).brief,care=b.care.join(' ');
 assert.equal(b.final,true);assert.match(care,/מה כבר הודפס/);assert.match(care,/העותקים יהיו זהים/);assert.match(care,/480.*500/);assert.match(care,/למרות הממצא: הקובץ קטן/);assert.match(care,/הגרסה הקודמת/);
 assert.equal(order({...base,answers:{press:1,late:1}}).brief,null);
});
test('מועד אחרון: מופיע בהודעה, ואישור באיחור חוזר להפקה במקום לעבור להדפסה',()=>{
 const messages=[{text:'הזמנה 4802, להחליף קובץ',time:'10:30',raw:{requestKind:e('change','להחליף'),orderNumber:e('4802','הזמנה 4802'),fileChange:e('replacement','להחליף קובץ')}}],answers={press:0,file:0};
 const due=o=>o.job.facts.find(f=>f.label==='מועד');
 let o=order({messages,records,answers,now:'10:40'});assert.equal(o.next.what,'confirm');assert.match(o.next.text,/צריך את האישור עד היום, 13\.12, 10:50/);assert.match(o.next.text,/שקראת ובדקת את כל הקובץ/);assert.doesNotMatch(o.next.core,/10:50/);assert.match(o.customer.until,/10:50/);
 o=order({messages,records,answers,now:'10:55'});assert.match(o.next.text,/כבר עבר/);
 const page=time=>({approvedAt:'10:45',content:{by:'page',time}}),yes={...answers,confirm:0};
 assert.equal(order({messages,records,answers:yes,page:page('10:50')}).next.type,'finish','בדיוק במועד זה עדיין בזמן');
 o=order({messages,records,answers:yes,page:page('10:57')});assert.equal(o.next.id,'due');assert.equal(o.next.options.length,2);assert.ok(due(o).bad);assert.equal(o.brief.final,false);
 o=order({messages,records,answers:{...yes,due:0},page:page('10:57')});assert.equal(o.next.type,'finish');assert.equal(due(o).value,'יום שני, 14.12');assert.match(o.brief.care.join(' '),/10:57.*ההפקה אישרה/);
 const late={...page('10:57'),newDue:'יום שלישי, 15.12'};
 o=order({messages,records,answers:{...yes,due:1},page:late});assert.equal(o.next.what,'refuse');assert.match(o.next.text,/15\.12.*מתאים לך/);assert.equal(o.customer.offer,'');assert.equal(o.brief.open[0].who,'הלקוח');
 o=order({messages,records,answers:{...yes,due:1},page:late,waiting:true});assert.equal(o.customer.offer,'יום שלישי, 15.12');assert.equal(o.next.resume.set,2);
 o=order({messages,records,answers:{...yes,due:2},page:late});assert.equal(o.next.type,'finish');assert.equal(due(o).value,'יום שלישי, 15.12');assert.match(due(o).note,/היה יום שני/);
 o=order({messages,records,answers:{...yes,due:1},page:late,waiting:true,handed:true});assert.equal(o.next.type,'handed');assert.match(o.title,/מחכה להפקה/);assert.ok(o.left);assert.equal(o.customer.offer,'');
 o=order({messages,records,answers:{...yes,due:1},page:late,closed:true});assert.match(o.next.text,/הטיפול הסתיים/);assert.equal(o.brief,null);
});
test('הגדלת כמות: ההפקה עונה על חומר ומועד, והמכירות על המחיר. הפחתה לא שואלת',()=>{
 const messages=[{text:'הזמנה 4821, להוריד 40',raw:{requestKind:e('change','להוריד'),orderNumber:e('4821','הזמנה 4821'),requestedQuantity:e(40,'40'),quantityKind:e('reduction','להוריד 40')}}],page={quantity:{value:1500,kind:'total'},since:1};
 assert.equal(order({messages,records,answers:{press:0}}).next.what,'confirm');
 let o=order({messages,records,page,answers:{press:0}});assert.deepEqual([o.next.id,o.next.team],['capacity','הפקה']);assert.match(o.next.text,/1,500 כוסות במקום 250.*15\.12/);
 o=order({messages,records,page,answers:{press:0,capacity:0}});assert.deepEqual([o.next.id,o.next.team],['price','מכירות']);
 o=order({messages,records,page,answers:{press:0,capacity:0,price:1,confirm:0}});assert.notEqual(o.next.type,'finish');assert.equal(o.brief.final,false);
 o=order({messages,records,page,answers:{press:0,capacity:1}});assert.ok(o.next.ends);assert.equal(o.job.nums[0].value,'250');
});
test('סירוב לכמות לא סוגר את תיקון הקובץ: ממשיכים עד בריף, וסגירה מוקדמת אומרת מה פתוח',()=>{
 const messages=[{text:'הזמנה 4790, להוסיף 70 ולהחליף קובץ',time:'10:00',raw:{requestKind:e('change','להוסיף'),orderNumber:e('4790','הזמנה 4790'),requestedQuantity:e(70,'70'),quantityKind:e('additional','להוסיף 70'),fileChange:e('replacement','להחליף קובץ')}}],no={press:0,capacity:1};
 let o=order({messages,records,answers:no});assert.equal(o.next.what,'refuse');assert.ok(!o.next.ends);assert.match(o.next.text,/ממשיכים לטפל: לעדכן את הקובץ/);
 o=order({messages,records,answers:no,waiting:true});assert.ok(o.next.resume.skip);assert.equal(o.left,3);
 o=order({messages,records,answers:no,handed:true});assert.deepEqual(o.next.open,['קובץ סופי','אישור של הלקוח','אישור תוכן הקובץ']);
 const go={messages,records,skip:['capacity']};
 o=order({...go,answers:no});assert.equal(o.next.id,'file');assert.equal(o.brief.final,false);assert.ok(!o.customer.rows[0].edit);
 o=order({...go,answers:{...no,file:0}});assert.equal(o.next.what,'confirm');assert.doesNotMatch(o.next.text,/70|570/);
 o=order({...go,answers:{...no,file:0,confirm:0},page:{content:{by:'staff',time:'10:30'}}});
 assert.equal(o.next.type,'finish');assert.equal(o.brief.final,true);assert.equal(o.job.nums[0].value,'500');assert.match(o.brief.care.join(' '),/ביקשו 570\. לא בוצע, נשאר 500/);assert.ok(!o.brief.agreed.some(r=>r.label==='הכמות'));
 assert.equal(order({...go,answers:{press:0}}).next.id,'capacity','בלי סירוב בתוקף, הבדיקה חוזרת');
});
test('כמות לפי הלקוח: הבריף לא מציג אותה כמספר שרשום בהזמנה',()=>{
 const messages=[{text:'הזמנה 4821 של 230, להוריד 40',time:'10:00',raw:{requestKind:e('change','להוריד'),orderNumber:e('4821','הזמנה 4821'),previousQuantity:e(230,'230'),requestedQuantity:e(40,'40'),quantityKind:e('reduction','להוריד 40')}}];
 const how=i=>order({messages,records,choices:{base:i},answers:{}}).job.nums[0];
 assert.equal(how(0).how,'250 בהזמנה, פחות 40');assert.equal(how(1).value,'190');assert.match(how(1).how,/^לפי 230 שכתב הלקוח, פחות 40\. בהזמנה היה רשום 250$/);
});
test('סירוב: מה שלא בוצע לא נשאר מסומן כסגור, לא אצל הצוות ולא אצל הלקוח',()=>{
 const messages=[first,{text:'הזמנה 4821',raw:{orderNumber:e('4821','הזמנה 4821')}}],o=order({messages,records,choices:{base:1},answers:{press:1,late:1}});
 assert.ok(row(o,'quantity').off);assert.equal(row(o,'quantity').ok,false);assert.match(row(o,'quantity').value,/ביקשו 200\. לא בוצע, נשאר 250/);assert.ok(!row(o,'confirm'));
 const c=o.customer.rows.find(r=>r.label==='הכמות');assert.equal(c.state,'off');assert.match(c.value,/^ביקשת 200/);assert.equal(o.job.nums[0].value,'250');assert.ok(o.next.bind);
});
