// Turns validated fields into an inbox card: what kind of request it is, who handles it,
// which words support each detail, what is still missing, and a reply draft when one is safe.
// Everything here is a fixed rule. The model never chooses the handler and never writes the draft.
(()=>{
'use strict';
const {validateExtraction,receiptClock,calculatedDate,resolveMissingYear}=globalThis.PrintEngine;
const num=new Intl.NumberFormat('en-US');
const days={today:'היום',tomorrow:'מחר',day_after_tomorrow:'מחרתיים',sunday:'יום ראשון',monday:'יום שני',tuesday:'יום שלישי',wednesday:'יום רביעי',thursday:'יום חמישי',friday:'יום שישי',saturday:'שבת'};
const pad=n=>String(n).padStart(2,'0');
const dateText=v=>typeof v==='string'?days[v]??v:`${pad(v.day)}.${pad(v.month)}${v.year?'.'+v.year:''}`;

function minutesText(m){
 if(m===30)return 'בחצי שעה';
 if(m===60)return 'בשעה';
 if(m===120)return 'בשעתיים';
 if(m%1440===0)return m===1440?'ביום':m===2880?'ביומיים':`ב־${m/1440} ימים`;
 return m%60===0?`ב־${m/60} שעות`:`ב־${num.format(m)} דקות`;
}

// Where the quoted words sit in the original message, or null when they cannot be placed exactly.
function locate(text,evidence){
 if(typeof evidence!=='string')return null;
 const plain=s=>s.replace(/[״“”„«»]/gu,'"').replace(/[׳‘’‚`´]/gu,"'").replace(/[־‐‑‒–—―−]/gu,'-').replace(/\s/gu,' ');
 let q=plain(evidence).trim();
 while(q.length>=2&&'"\''.includes(q[0])&&q[0]===q.at(-1))q=q.slice(1,-1).trim();
 if(!q)return null;
 const t=plain(text),digit=c=>/\d/.test(c??'');
 for(let i=t.indexOf(q);i!==-1;i=t.indexOf(q,i+1)){
  if((digit(q[0])&&digit(t[i-1]))||(digit(q.at(-1))&&digit(t[i+q.length])))continue;
  return [i,i+q.length];
 }
 return null;
}

// When the quote is a whole sentence but the value itself appears in it, point at the value.
function span(text,evidence,value){
 const whole=locate(text,evidence);
 if(!whole)return null;
 const inner=locate(text.slice(...whole),value);
 return inner?[whole[0]+inner[0],whole[0]+inner[1]]:whole;
}

const simple={
 complaint:{kind:'תלונה',owners:['שירות'],urgent:true,why:'תלונה עוברת מיד לאדם. המערכת לא מנסחת תשובה ולא מבטיחה הדפסה חוזרת או פיצוי.',
  missing:['מספר ההזמנה','תמונה של הבעיה','מתי צריך את הפתרון']},
 status_question:{kind:'שאלת סטטוס',owners:['שירות'],why:'את התשובה יודעים רק בייצור, ולכן אין כאן טיוטה.',missing:['מספר ההזמנה','מה המצב בייצור']},
 price_question:{kind:'שאלת מחיר',owners:['מכירות'],missing:['גודל','כמות','האם יש קובץ מוכן'],
  draft:p=>`היי, תודה על הפנייה. כדי לבדוק מחיר${p?` ל${p}`:''}, איזה גודל וכמה יחידות צריך? ויש כבר קובץ מוכן?`},
 availability_question:{kind:'שאלת זמינות',owners:['מכירות'],missing:['גודל וכמות','האם אפשר לספק'],
  draft:p=>`היי, תודה על הפנייה${p?` בנושא ${p}`:''}. איזה גודל וכמה יחידות צריך? נבדוק זמינות ונחזור עם תשובה.`},
 new_order:{kind:'הזמנה חדשה',owners:['מכירות'],missing:['גודל וכמות','מתי צריך','האם יש קובץ מוכן'],
  draft:p=>`היי, תודה על הפנייה${p?` בנושא ${p}`:''}. איזה גודל וכמה יחידות צריך, ומתי? נבדוק ונחזור עם הצעת מחיר.`},
 other:{kind:'פנייה אחרת',owners:['בדיקה ידנית'],why:'הפנייה לא מתאימה לסוג מוכר, ולכן אדם קורא אותה לפני שעונים.',missing:['מה הלקוח צריך']}
};
const unknown={kind:'סוג לא ברור',owners:['בדיקה ידנית'],why:'לא היה בהודעה ציטוט שמספיק כדי לקבוע את סוג הפנייה, ולכן היא עוברת לאדם.',missing:['מה הלקוח צריך']};

// The model sometimes quotes every detail of a change and leaves the kind empty. Those details are enough.
const kindOf=f=>f.requestKind?.value??(f.fileChange?.value==='replacement'||f.revisionPage||f.deliveryTimeShift||(f.requestedQuantity&&['additional','reduction'].includes(f.quantityKind?.value))?'change':null);

function triage({text,raw,receivedAt=null,timeZone='Asia/Jerusalem'}){
 const {fields:f,ignored}=validateExtraction({text,input:raw});
 const clock=receiptClock(receivedAt,timeZone);
 const v=k=>f[k]?.value??null;
 const facts=[],calc=[];
 const fact=(label,value,entry)=>facts.push({label,value,evidence:entry.evidence,range:span(text,entry.evidence,value)});
 const kind=kindOf(f),change=kind==='change';
 const q=v('requestedQuantity'),op=v('quantityKind'),prev=v('previousQuantity');

 if(q!==null){
  // The operation quote ("להוריד 30") says more than the bare number, so it wins when it has both.
  const entry=f.quantityKind&&locate(f.quantityKind.evidence,f.requestedQuantity.evidence)?f.quantityKind:f.requestedQuantity;
  fact(change?'הבקשה':'כמות',op==='reduction'?`להפחית ${num.format(q)}`:op==='additional'?`להוסיף ${num.format(q)}`:op==='total'?`${num.format(q)} בסך הכול`:num.format(q),entry);
 }
 if(f.deliveryTimeShift)fact('שינוי שעה',`${v('deliveryTimeShift').direction==='earlier'?'להקדים':'לדחות'} ${minutesText(v('deliveryTimeShift').minutes)}`,f.deliveryTimeShift);
 if(f.fileChange)fact('הקובץ',{replacement:'להחליף או לתקן',unchanged:'נשאר ללא שינוי',unclear:'לא ברור אם משתנה'}[v('fileChange')],f.fileChange);
 if(f.revisionPage)fact('עמוד לתיקון',String(v('revisionPage')),f.revisionPage);
 if(f.revisionDetail)fact(kind==='complaint'?'הבעיה':'התיקון',v('revisionDetail'),f.revisionDetail);
 if(f.product)fact(f.additionalProduct?'ההזמנה הקיימת':'המוצר',v('product'),f.product);
 if(prev!==null)fact('הכמות היום',num.format(prev),f.previousQuantity);
 if(f.additionalProduct)fact('מוצר נוסף',v('additionalProduct'),f.additionalProduct);
 if(f.additionalProductQuantity)fact('כמות מהנוסף',num.format(v('additionalProductQuantity')),f.additionalProductQuantity);
 if(f.previousDeliveryDate)fact('המועד הקודם',dateText(v('previousDeliveryDate')),f.previousDeliveryDate);
 if(f.deliveryDate)fact(change?'מועד מבוקש':'מועד שהוזכר',dateText(v('deliveryDate')),f.deliveryDate);
 if(f.relativeDate)fact(change?'מועד מבוקש':'מועד שהוזכר',dateText(v('relativeDate')),f.relativeDate);
 if(f.deliveryTime)fact('שעה',v('deliveryTime'),f.deliveryTime);
 if(f.deliveryMethod)fact('מסירה',v('deliveryMethod')==='pickup'?'איסוף':'משלוח',f.deliveryMethod);
 if(f.uniformity)fact('אחידות',v('uniformity')==='same'?'כל העותקים זהים':'מותר לפצל בין גרסאות',f.uniformity);

 if(change&&prev!==null&&q!==null&&(op==='additional'||(op==='reduction'&&prev>q)))
  calc.push({label:'אחרי השינוי',value:num.format(op==='additional'?prev+q:prev-q)});
 // A complaint with a deadline ("the event is tomorrow") must not ask for it again, even when the model did not quote it.
 const soon=kind==='complaint'&&!f.relativeDate&&!f.deliveryDate?/(?<![א-ת])(?:מחרתיים|מחר)(?: ב(?:בוקר|צהריים|ערב))?(?![א-ת])/.exec(text):null;
 if(soon)facts.push({label:'מועד שהוזכר',value:soon[0],evidence:soon[0],range:[soon.index,soon.index+soon[0].length]});
 const dated=f.deliveryDate?resolveMissingYear(f.deliveryDate,f.deliveryTime,clock):calculatedDate(f.relativeDate,clock,f.deliveryTime);
 if(dated?.source==='calculated')calc.push({label:'התאריך',value:dateText(dated.value)});

 let card;
 if(change)card=changeCard(f,v,q,op,calc);
 else{
  const base=simple[kind]??unknown;
  const known=[f.requestedQuantity&&'כמות',(f.relativeDate||f.deliveryDate||soon)&&'מתי'].filter(Boolean);
  card={kind:base.kind,owners:base.owners,missing:base.missing.filter(m=>!known.some(k=>m===k||(k==='מתי'&&m.startsWith('מתי')))),draft:base.draft?base.draft(v('product')):null,why:base.why??''};
 }
 // The quote that marks a complaint is the problem itself, so it leads the card.
 if(kind==='complaint'&&!f.revisionDetail)facts.unshift({label:'הבעיה',value:f.requestKind.evidence.replace(/^["'״]+|["'״]+$/g,''),evidence:f.requestKind.evidence,range:locate(text,f.requestKind.evidence)});
 if(f.requestKind)facts.push({label:'סוג הפנייה',value:simple[kind]?.kind??'שינוי בהזמנה',evidence:f.requestKind.evidence,range:locate(text,f.requestKind.evidence)});
 return {...card,urgent:kind==='complaint',facts,calc,ignored,fields:f};
}

const and=a=>a.length<2?a.join(''):a.slice(0,-1).join(', ')+' ו'+a.at(-1);
// The noun the customer used with the number ("30 כוסות", "50 עותקים"), else the order's own unit.
const nounOf=f=>{const m=/\d[\d,]*\s+([\u05d0-\u05ea\u05f3"]{2,})/.exec(f.requestedQuantity?.evidence??'');return m&&!['עוד','יותר','פחות','בסך'].includes(m[1])?m[1]:null};
function changeCard(f,v,q,op,calc,unit=null){
 const kinds=[],owners=[],missing=f.orderNumber?[]:['מספר ההזמנה'],got=[],ask=f.orderNumber?[]:['מה מספר ההזמנה?'],check=[];
 const part=(kind,owner)=>{kinds.push(kind);if(!owners.includes(owner))owners.push(owner);};
 if(q!==null||op){
  part('שינוי כמות','הפקה');missing.push('האם ההדפסה כבר התחילה');check.push('אם ההזמנה כבר נכנסה להדפסה');
  const after=calc.find(c=>c.label==='אחרי השינוי')?.value;
  if(q===null){got.push('לשנות את הכמות');ask.push('מה הכמות המבוקשת?');missing.push('הכמות המבוקשת');}
  else if(!op){got.push(`לשנות את הכמות (${num.format(q)})`);ask.push(`האם ${num.format(q)} הם תוספת, הפחתה או הכמות הכוללת?`);missing.push('תוספת, הפחתה או סך הכול');}
  else got.push((op==='reduction'?`להפחית ${num.format(q)}`:op==='additional'?`להוסיף ${num.format(q)}`:`לעדכן את הכמות ל־${num.format(q)}`)+(op==='total'?'':` ${unit??nounOf(f)??'יחידות'}`)+(after?`, כך שיהיו ${after} בסך הכול`:''));
 }
 if(['replacement','unclear'].includes(v('fileChange'))||f.revisionPage||f.revisionDetail){
  part('שינוי קובץ','גרפיקה');got.push(f.revisionPage?`לתקן את עמוד ${v('revisionPage')}`:'לעדכן את הקובץ');
  ask.push('אפשר לשלוח לנו קובץ סופי מעודכן?');missing.push('קובץ סופי מעודכן','האם הקובץ הקודם כבר ירד לדפוס');check.push('אם הקובץ הקודם כבר ירד לדפוס');
 }
 if(f.additionalProduct||f.additionalProductQuantity){
  part('תוספת להזמנה','מכירות');got.push(`להוסיף ${f.additionalProductQuantity?num.format(v('additionalProductQuantity'))+' ':''}${v('additionalProduct')??'מוצר נוסף'} להזמנה`);
  if(!f.additionalProductQuantity){ask.push(`כמה ${v('additionalProduct')??'יחידות'} צריך, ובאיזה גודל?`);missing.push('כמות וגודל של המוצר הנוסף');}
  missing.push('מחיר למוצר הנוסף');check.push('זמינות ומחיר למוצר הנוסף');
 }
 if(f.deliveryTimeShift||f.deliveryDate||f.relativeDate||f.deliveryTime||f.deliveryMethod||f.previousDeliveryDate){
  part('שינוי מסירה','שירות');
  got.push(f.deliveryTimeShift?`${v('deliveryTimeShift').direction==='earlier'?'להקדים':'לדחות'} את המסירה ${minutesText(v('deliveryTimeShift').minutes)}`:'לשנות את פרטי המסירה');
  if(f.deliveryTimeShift&&!f.deliveryTime)missing.push('השעה שנקבעה במקור');
  missing.push('האם המשלוחים יכולים לעמוד בזה');check.push('מול המשלוחים');
 }
 if(!kinds.length)return {kind:'שינוי בהזמנה',kinds,got,ask:[...ask,'מה צריך לשנות?'],owners:['שירות'],missing:[...missing,'מה בדיוק לשנות'],why:'',
  draft:'היי, קיבלנו בקשה לשינוי בהזמנה. מה מספר ההזמנה, ומה צריך לשנות? נבדוק ונחזור עם תשובה.'};
 return {kind:kinds.join(' · '),kinds,got,ask,owners,missing,why:'',
  draft:`היי, קיבלנו את הבקשה ${and(got)}. ${ask.length?ask.join(' ')+' ':''}נבדוק ${and(check)}, ונחזור עם תשובה לפני שמשנים משהו.`};
}
// One open order: every message so far, what is closed, what is still open, and the single next step.
// state: {name, messages:[{text,raw,receivedAt,question}], answers:{check:option}, choices:{field:option}, page, waiting, closed,
//  handed: passed on but nobody has finished with it yet, to: the team a person picked instead,
//  records: the shop's own orders by number, see orders.js}
// page is what the customer did on the order page: {quantity:{value,kind}, file:name, report:[{level,text}] from pdfcheck.js, since:index of the first message after the last change there}
const teamWaits={'הפקה':'ההפקה צריכה לענות','גרפיקה':'הגרפיקה צריכה לענות','מכירות':'המכירות צריכות לענות','שירות':'השירות צריך לענות'};
const outside=['price_question','availability_question','new_order'];
const amount=(op,q)=>op==='reduction'?`להפחית ${num.format(q)}`:op==='additional'?`להוסיף ${num.format(q)}`:op==='total'?`${num.format(q)} בסך הכול`:num.format(q);
const shown=(field,v)=>field==='deliveryTimeShift'?`${v.direction==='earlier'?'להקדים':'לדחות'} ${minutesText(v.minutes)}`:/Date$/.test(field)?dateText(v):field==='deliveryMethod'?(v==='pickup'?'איסוף':'משלוח'):typeof v==='number'?num.format(v):String(v);
const fieldNames={orderNumber:'מספר ההזמנה',product:'המוצר',previousQuantity:'הכמות היום',additionalProduct:'המוצר הנוסף',additionalProductQuantity:'הכמות מהמוצר הנוסף',revisionPage:'העמוד לתיקון',revisionDetail:'התיקון',deliveryDate:'המועד',relativeDate:'המועד',deliveryTime:'השעה',deliveryTimeShift:'שינוי השעה',deliveryMethod:'המסירה'};

// Two different values without a correction: a person picks, the system never guesses or adds them up alone.
function collisions(f,conflicts){
 const out=[],amounts=conflicts.filter(c=>['requestedQuantity','quantityKind'].includes(c.field));
 if(amounts.length){
  const last=k=>amounts.filter(c=>c.field===k).at(-1)?.proposed;
  const q=f.requestedQuantity?.value,op=f.quantityKind?.value,q2=last('requestedQuantity')??q,op2=last('quantityKind')??op;
  const options=[[q,op],[q2,op2]];
  if(op===op2&&op&&op!=='total'&&q!==q2)options.push([q+q2,op]);
  out.push({id:'quantity',label:'הכמות',at:amounts.at(-1).message,evidence:amounts.at(-1).evidence,
   options:options.map(([a,b],i)=>({label:amount(b,a)+(i===2?' ביחד':''),set:{requestedQuantity:a,quantityKind:b}}))});
 }
 for(const c of conflicts)if(fieldNames[c.field])out.push({id:c.field,label:fieldNames[c.field],at:c.message,evidence:c.evidence,
  options:[c.current,c.proposed].map(v=>({label:shown(c.field,v),set:{[c.field]:v}}))});
 return out;
}

// A request the shop turned down, when the same order holds others: the row it ends and the checks that go with it.
const TURNED={capacity:['שינוי כמות','quantity',['capacity','price']],xready:['תוספת להזמנה','extra',['spec','xfile','xready','stock']],stock:['תוספת להזמנה','extra',['spec','xfile','xready','stock']],ready:['שינוי מסירה','delivery',['ready','ship']],ship:['שינוי מסירה','delivery',['ready','ship']]};
const OWNER={'שינוי כמות':'הפקה','שינוי קובץ':'גרפיקה','תוספת להזמנה':'מכירות','שינוי מסירה':'שירות'};
function order({name='',messages,answers={},choices={},page={},waiting=false,closed=false,handed=false,skip=[],to:picked=null,records={},spec=null,now='',edited=[],approval=null,timeZone='Asia/Jerusalem'}){
 const merged=globalThis.PrintEngine.mergeThread(messages),f={...merged.fields};
 const record=records[f.orderNumber?.value]??null,said=f.previousQuantity,said0=said?.value;
 const clash=collisions(f,merged.conflicts).filter(c=>!(c.id==='quantity'&&page.quantity));
 if(record){
  if(f.product)f.product={...f.product,value:record.unit};
  // The customer remembers one amount and the order says another: a person settles it before any sum is made.
  if(said&&said.value!==record.quantity&&!page.quantity)clash.push({id:'base',row:'quantity',label:'הכמות בהזמנה',at:said.message,evidence:said.evidence,
   value:`בהזמנה רשום ${num.format(record.quantity)}, והלקוח כתב ${num.format(said.value)}`,
   text:`הלקוח כתב ${num.format(said.value)}, אבל בהזמנה רשום ${num.format(record.quantity)}. מה הכמות הנכונה לפני השינוי?`,
   options:[[record.quantity,'לפי ההזמנה'],[said.value,'לפי הלקוח']].map(([q,t])=>({label:`${num.format(q)}, ${t}`,set:{previousQuantity:q}}))});
  else if(f.requestedQuantity||f.quantityKind)f.previousQuantity={...said,value:record.quantity};
 }
 const undecided=clash.filter(c=>choices[c.id]===undefined);
 for(const c of clash)if(choices[c.id]!==undefined)for(const [k,value] of Object.entries(c.options[choices[c.id]].set))f[k]={...f[k],value,updated:false};
 // A number typed into a field needs no reading, so it wins over anything said in the chat.
 const asked=merged.fields.quantityKind?.value??null;
 if(page.quantity&&f.requestedQuantity){f.requestedQuantity={...f.requestedQuantity,value:page.quantity.value,updated:false};f.quantityKind={...f.quantityKind,value:page.quantity.kind}}
 if(f.confirmsSummary&&f.confirmsSummary.message<(page.since??0))f.confirmsSummary=null;
 const v=k=>f[k]?.value??null,kind=kindOf(f),hi=name?`היי ${name}, `:'היי, ';
 const source=(...keys)=>{
  const e=keys.map(k=>f[k]).find(Boolean);
  return e?{at:e.message,range:locate(messages[e.message].text,e.evidence)}:{};
 };
 const ignored=merged.ignored;
 const report=page.file?page.report??[]:[],faults=report.filter(r=>r.level==='bad').map(r=>r.text);

 // Not a conversation about an open order: recognize it, hand it over and stop.
 if(!['change','status_question'].includes(kind)){
  const at=f.requestKind?.message??0,c=triage({...messages[at],timeZone}),sales=outside.includes(kind);
  const rows=c.facts.filter(x=>x.label!=='סוג הפנייה').map((x,i)=>({id:'f'+i,label:x.label,value:x.value,ok:true,at,range:x.range}));
  if(!sales)rows.push(...c.missing.map((m,i)=>({id:'m'+i,label:m,value:'צריך לברר',ok:false})));
  const to=picked??(sales?'מכירות':kind==='complaint'?'שירות':'בדיקה ידנית'),hot=kind==='complaint',wait=handed&&!closed;
  return {mode:sales?'sales':kind==='complaint'?'complaint':'manual',kind:c.kind,owners:[to],urgent:c.urgent,rows,left:rows.filter(r=>!r.ok).length,ignored,fields:f,
   title:sales?`פנייה חדשה, ${closed?'עברה':'עוברת'} ל${to}`:hot?(closed?'התלונה טופלה':`תלונה דחופה, ${wait?'מחכה':'עוברת'} ל${to}`):closed?'הפנייה טופלה':wait?`הפנייה מחכה ל${to}`:picked?`הפנייה עוברת ל${to}`:'לא ברור מה מבקשים, אדם קורא',
   next:closed?{type:'done',text:sales?`הפנייה הועברה ל${to}.`:'מישהו מהצוות סימן שהטיפול הסתיים.'}:
    wait?{type:'handed',to,text:'הפנייה הועברה, אבל היא נשארת פתוחה עד שמישהו מסמן שהטיפול הסתיים.'}:{type:'handoff',to,text:sales?'אין כאן הזמנה פתוחה, ולכן המערכת לא ממשיכה את השיחה.':c.why}};
 }

 const rows=[],checks=[],number=v('orderNumber'),the=number?`הזמנה ${number}`:'ההזמנה';
 const check=(id,team,label,question,options)=>checks.push({id,team,label,question,options});
 rows.push({id:'number',label:'מספר ההזמנה',ok:!!number,value:number??'',...source('orderNumber')});
 const cutoff=record?.cutoff??null,passed=!!cutoff?.sameDay&&now>cutoff.sameDay;
 const until=what=>!cutoff?'':passed?` המועד האחרון שההפקה קבעה (${cutoff.text}) כבר עבר, ולכן אחרי האישור נבדוק מחדש את מועד ההזמנה.`:` לפי ההפקה, צריך ${what} עד ${cutoff.text}. אחרי זה נבדוק מחדש את מועד ההזמנה.`;
 let card,ask=[],hour=null;
 // "Everything is known" is not enough to print by, so the size, the paper and the file are written down.
 const specText=spec?`גודל: ${spec.size}. נייר: ${spec.paper}. ${spec.print?`הדפסה וגימור: ${spec.print}. `:''}קובץ: ${spec.file}`:'';
 if(kind==='status_question'){
  card={kind:'שאלת סטטוס',owners:['שירות']};
  if(!number)ask.push('מה מספר ההזמנה?');
  check('state','הפקה','מצב ההזמנה',`מה המצב של ${the}?`,[
   {label:'מוכנה',ok:true,value:'מוכנה',text:`${the} מוכנה. אפשר לתאם איסוף או משלוח.`},
   {label:'עדיין בעבודה',ok:true,value:'עדיין בעבודה',text:`${the} עדיין בעבודה. ${record?`המועד שנקבע הוא ${record.due}. `:''}נעדכן כשהיא תהיה מוכנה.`}]);
 }else{
  const q=v('requestedQuantity'),op=v('quantityKind'),prev=v('previousQuantity'),calc=[];
  const tooMany=!!record&&op==='reduction'&&q!==null&&q>=prev;
  const after=prev!==null&&q!==null?(op==='additional'?prev+q:op==='reduction'&&prev>q?prev-q:op==='total'?q:null):null;
  if(after!==null&&op!=='total')calc.push({label:'אחרי השינוי',value:num.format(after)});
  card=changeCard(f,v,q,op,calc,record?.unit);ask=card.ask;
  if(tooMany)ask.push(`ביקשת להפחית ${num.format(q)}, ובהזמנה יש ${num.format(prev)}. כמה צריך בסך הכול?`);
  // With the original hour at hand, "two hours earlier" becomes an actual hour.
  const shift=v('deliveryTimeShift');
  if(record?.time&&shift){const [h,m]=record.time.split(':').map(Number),t=h*60+m+(shift.direction==='earlier'?-1:1)*shift.minutes;
   if(t>=0&&t<1440){hour=`${pad(Math.floor(t/60))}:${pad(t%60)}`;card.got=card.got.map(g=>/^(להקדים|לדחות) את המסירה/.test(g)?`${g}, לשעה ${hour}`:g)}}
  const has=k=>card.kinds.includes(k),added=v('additionalProduct')??'המוצר הנוסף';
  if(has('שינוי כמות')){
   const was=f.requestedQuantity?.updated?`. עודכן, היה ${num.format(f.requestedQuantity.previousValue)}`:'',known=q!==null&&!!op&&!tooMany;
   const both=f.quantityKind&&f.requestedQuantity&&f.quantityKind.message===f.requestedQuantity.message&&locate(f.quantityKind.evidence,f.requestedQuantity.evidence);
   rows.push({id:'quantity',label:'הכמות',ok:known,
    value:tooMany?`ביקשו להפחית ${num.format(q)} מתוך ${num.format(prev)}`:!known?'':after!==null?`${num.format(after)} ${record?.unit??v('product')??'יחידות'} במקום ${num.format(prev)}`:amount(op,q)+(v('product')?` (${v('product')})`:''),
    note:page.quantity?'עודכן בדף ההזמנה':known&&after!==null?amount(op,q)+was:was.slice(2),...(page.quantity?{}:both?source('quantityKind'):source('requestedQuantity','quantityKind'))});
  }
  if(has('שינוי קובץ'))rows.push({id:'fix',label:'התיקון בקובץ',ok:true,value:[f.revisionPage&&`עמוד ${v('revisionPage')}`,v('revisionDetail')].filter(Boolean).join(': ')||'להחליף את הקובץ',...source('revisionDetail','revisionPage','fileChange')});
  if(has('תוספת להזמנה'))rows.push({id:'extra',label:'מוצר נוסף',ok:!!f.additionalProductQuantity&&!!f.additionalProduct,value:`${f.additionalProductQuantity?num.format(v('additionalProductQuantity'))+' ':''}${v('additionalProduct')??''}`,note:f.additionalProductQuantity?'':'חסרה הכמות',...source('additionalProductQuantity','additionalProduct')});
  if(has('שינוי מסירה'))rows.push({id:'delivery',label:'המסירה',ok:true,value:hour?`${hour} במקום ${record.time}`:[f.deliveryTimeShift&&shown('deliveryTimeShift',v('deliveryTimeShift')),f.deliveryDate&&dateText(v('deliveryDate')),f.relativeDate&&dateText(v('relativeDate')),f.deliveryTime&&v('deliveryTime'),f.deliveryMethod&&shown('deliveryMethod',v('deliveryMethod'))].filter(Boolean).join(', ')||'לשנות את המועד',...source('deliveryTimeShift','deliveryDate','relativeDate','deliveryTime','deliveryMethod','previousDeliveryDate')});
  if(!card.kinds.length)rows.push({id:'what',label:'מה לשנות',ok:false,value:''});

  if(has('שינוי כמות')||has('שינוי קובץ'))check('press','הפקה','האם ההדפסה התחילה',`האם ההדפסה של ${the} כבר התחילה?`,[
   {label:'עוד לא התחילה',ok:true,value:'עוד לא'},
   {label:'כבר התחילה',ok:true,value:'כבר התחילה'}]);
  if(answers.press===1&&checks.some(c=>c.id==='press'))check('late','הפקה','שינוי אחרי תחילת ההדפסה',`ההדפסה של ${the} כבר התחילה. עוד אפשר לשנות אותה כמו שהלקוח ביקש?`,[
   {label:'עוד אפשר',ok:true,value:'ההפקה אישרה'},
   {label:'אי אפשר',ok:false,final:true,value:'אי אפשר לשנות',text:`ההדפסה של ${the} כבר התחילה, ולכן אי אפשר לשנות אותה. ההזמנה ממשיכה כמו שהייתה.`}]);
  // More units need more material, more time and a price. Nobody may skip that because the sum is right.
  if(has('שינוי כמות')&&q!==null&&!tooMany&&(op==='additional'||op==='total'&&(prev===null||q>prev))){
   const all=after!==null?`${num.format(after)} ${record?.unit??v('product')??'יחידות'}`:amount(op,q);
   check('capacity','הפקה','חומר ומועד לכמות החדשה',`הכמות גדלה: ${all}${prev!==null?` במקום ${num.format(prev)}`:''}. יש חומר, ועומדים במועד${record?` (${record.due})`:''}?`,[
    {label:'כן, אפשר',ok:true,value:'יש חומר ועומדים במועד'},
    {label:'אי אפשר',ok:false,final:true,value:'אי אפשר להגדיל',text:`בדקנו, ואי אפשר להגדיל את הכמות ב${the} עד המועד שנקבע. הכמות המקורית נשארת.`,then:'הכמות המקורית נשארת.'}]);
   check('price','מכירות','מחיר הכמות החדשה',`הלקוח אישר את המחיר של הכמות החדשה (${all})?`,[
    {label:'כן, סוכם',ok:true,value:'סוכם'},
    {label:'עוד לא',ok:false,resume:'המחיר סוכם',set:0,value:'המחיר עוד לא סוכם',text:`אפשר להגדיל את הכמות ב${the}. לפני שממשיכים צריך לסכם את המחיר, ונחזור אליך איתו.${until('את האישור')}`,then:'מחכים שהלקוח יאשר את המחיר.'}]);
  }
  if(has('שינוי קובץ'))check('file','גרפיקה','קובץ סופי',faults.length?`בבדיקה הראשונית של ${page.file} נמצאה בעיה. הקובץ מוכן להדפסה?`:`הקובץ המתוקן של ${the} הגיע, והוא מוכן להדפסה?`,[
   {label:faults.length?'לאשר למרות הממצא':'הגיע ומוכן',ok:true,value:faults.length?'אושר למרות הממצא':'הגיע ונבדק'},
   {label:faults.length?'להחזיר ללקוח':'עוד לא',ok:false,resume:'הגיע קובץ חדש',value:'עוד אין קובץ שאפשר להדפיס',text:faults.length?`בדקנו את הקובץ של ${the}, וצריך לתקן אותו לפני ההדפסה. ${faults.join('. ')}. אפשר לשלוח קובץ מתוקן?${until('את הקובץ ואת האישור')}`:`עוד חסר לנו קובץ סופי שאפשר להדפיס עבור ${the}. אפשר לשלוח אותו שוב?${until('את הקובץ ואת האישור')}`,then:'מחכים לקובץ סופי.'}]);
  // Nothing in the chat can close this one: size and paper are asked in the first reply and often left unanswered.
  if(has('תוספת להזמנה'))check('spec','מכירות','מפרט המוצר הנוסף',`ידוע הכול כדי להדפיס ${rows.find(r=>r.id==='extra').value}? גודל, נייר, הדפסה, גימור וקובץ.`,[
   {label:'הכול ידוע',ok:true,value:specText||'גודל, נייר וקובץ ידועים'},
   {label:'חסרים פרטים',ok:false,resume:'הפרטים הגיעו',value:'חסרים גודל, נייר או קובץ',text:`כדי להדפיס ${rows.find(r=>r.id==='extra').value} חסרים לנו עוד פרטים: הגודל, סוג הנייר וקובץ מוכן להדפסה. אפשר לשלוח?${until('את הפרטים ואת האישור')}`,then:'מחכים לפרטים של המוצר הנוסף.'}]);
  if(has('תוספת להזמנה'))check('xfile','גרפיקה','קובץ המוצר הנוסף',`הקובץ של ${rows.find(r=>r.id==='extra').value}${spec?.file?` (${spec.file})`:''} נבדק, והוא מוכן להדפסה?`,[
   {label:'נבדק ומוכן',ok:true,value:'נבדק ומוכן להדפסה'},
   {label:'עוד לא',ok:false,resume:'הגיע קובץ חדש',value:'עוד אין קובץ שאפשר להדפיס',text:`עוד חסר לנו קובץ שאפשר להדפיס עבור ${added}. אפשר לשלוח אותו?${until('את הקובץ ואת האישור')}`,then:'מחכים לקובץ של המוצר הנוסף.'}]);
  if(has('תוספת להזמנה'))check('xready','הפקה','מועד המוצר הנוסף',`יש חומר ל־${rows.find(r=>r.id==='extra').value}, והתוספת תהיה מוכנה ${record?`עד ${record.due}`:'למועד של ההזמנה'}?`,[
   {label:'כן, עומדים במועד',ok:true,value:'יש חומר ועומדים במועד'},
   {label:'אי אפשר',ok:false,final:true,value:'אי אפשר להספיק',text:`בדקנו, ואי אפשר להכין ${rows.find(r=>r.id==='extra').value} עד המועד של ${the}. ההזמנה המקורית נשארת כמו שהיא.`,then:'ההזמנה המקורית נשארת בלי התוספת.'}]);
  if(has('תוספת להזמנה'))check('stock','מכירות','זמינות ומחיר',`אפשר לספק ${rows.find(r=>r.id==='extra').value}, והמחיר סוכם?`,[
   {label:'כן, סוכם',ok:true,value:'סוכם'},
   {label:'אי אפשר',ok:false,final:true,value:'אי אפשר לספק',text:`בדקנו, ולא נוכל להוסיף ${v('additionalProduct')??'את המוצר'} ל${the}. ההזמנה המקורית נשארת כמו שהיא.`,then:'ההזמנה המקורית נשארת בלי התוספת.'}]);
  // Before asking the couriers: will the work be ready by then at all?
  if(has('שינוי מסירה')&&(shift?.direction==='earlier'||f.deliveryDate||f.relativeDate||f.deliveryTime))check('ready','הפקה','מוכן למועד החדש',`העבודה של ${the} תהיה מוכנה ${hour?`עד ${hour}`:'למועד החדש'}?`,[
   {label:'תהיה מוכנה',ok:true,value:'תהיה מוכנה'},
   {label:'לא תהיה מוכנה',ok:false,final:true,value:'לא תהיה מוכנה בזמן',text:`בדקנו, ו${the} לא תהיה מוכנה למועד שביקשת. המועד המקורי נשאר.`,then:'המועד המקורי נשאר.'}]);
  if(has('שינוי מסירה'))check('ship','שירות','המשלוחים',`המשלוחים יכולים לעמוד בשינוי: ${rows.find(r=>r.id==='delivery').value}?`,[
   {label:'אפשר',ok:true,value:'אפשר'},
   {label:'אי אפשר',ok:false,final:true,value:'אי אפשר לעמוד בזה',text:`בדקנו מול המשלוחים, ואי אפשר לשנות את המסירה של ${the} כמו שביקשת. המועד המקורי נשאר.`,then:'המועד המקורי נשאר.'}]);
 }
 // What was refused must not keep its tick: not for the team and not for the customer.
 const refuse=r=>{
  const q=v('requestedQuantity'),p=v('previousQuantity'),op=v('quantityKind'),sum=p===null?null:op==='additional'?p+q:op==='reduction'?p-q:q;
  Object.assign(r,{ok:false,off:true,value:r.id==='quantity'?`ביקשו ${sum===null?amount(op,q):num.format(sum)}. לא בוצע${record?`, נשאר ${num.format(record.quantity)}`:''}`:`${r.value}. לא בוצע`,note:''});
 };
 // The customer was told no about one request, and the team went on with the others. From here the order is only the others.
 const turned=skip.filter(id=>checks.find(c=>c.id===id)?.options[answers[id]]?.final),gone=[];
 for(const id of turned){
  const [k,rowId,ids]=TURNED[id],i=card.kinds.indexOf(k),c=checks.find(c=>c.id===id);if(i<0)continue;
  card.kinds.splice(i,1);card.got.splice(i,1);refuse(rows.find(r=>r.id===rowId));
  gone.push({id,label:c.label,ok:false,off:true,value:c.options[answers[id]].value});
  for(let j=checks.length-1;j>=0;j--)if(ids.includes(checks[j].id))checks.splice(j,1);
 }
 if(gone.length)card.owners=[...new Set(card.kinds.map(k=>OWNER[k]))];
 for(const c of undecided){
  const row=rows.find(r=>r.id===(c.row??c.id))??rows[rows.push({id:c.id,label:c.label})-1];
  Object.assign(row,{ok:false,off:false,clash:c.id,value:c.value??'בשיחה יש שתי תשובות שונות',note:'',at:c.at,range:locate(messages[c.at].text,c.evidence)});
 }
 for(const r of rows)if(!r.ok&&!r.off&&!r.clash){r.fromCustomer=true;r.value||=waiting?'שאלנו, מחכים לתשובה':'חסר, צריך לשאול'}
 for(const c of checks){const a=c.options[answers[c.id]];rows.push({id:c.id,label:c.label,ok:!!a?.ok,value:a?.value??(c.id==='file'&&page.file?`${page.file} הגיע. `:'')+teamWaits[c.team],...(a?.ok&&c.id==='file'&&page.file?{note:page.file}:{}),...(c.id==='file'&&report.length?{report}:{})})}
 rows.push(...gone);
 const before=rows.every(r=>r.ok||r.off),change=kind==='change',summed=before&&(!!f.confirmsSummary||answers.confirm===0);
 // Approving the summary is not proofreading. With a new file, the customer also confirms its content, in a separate and explicit step.
 const proof=checks.some(c=>['file','xfile'].includes(c.id)),read=before&&!!page.content,yes=summed&&(!proof||read);
 const fixed=rows.find(r=>r.id==='fix'),files=and([...(checks.some(c=>c.id==='file')?[`את כל הקובץ${f.revisionPage?`, כולל עמוד ${v('revisionPage')}`:''}`]:[]),...(checks.some(c=>c.id==='xfile')?[`את הקובץ של המוצר הנוסף${f.additionalProduct?` (${v('additionalProduct')})`:''}`]:[])]),reading=`קראת ובדקת ${files}`;
 if(change)rows.push({id:'confirm',label:'אישור של הלקוח',ok:summed,value:summed?'הסיכום אושר':before&&waiting?'שלחנו סיכום, מחכים לתשובה':'עוד לא ביקשנו',...(summed?source('confirmsSummary'):{})});
 if(change&&proof)rows.push({id:'content',label:'אישור תוכן הקובץ',ok:read,value:read?'הלקוח קרא ובדק':'הלקוח עוד לא אישר'});
 // Production set a time for the file and the approval. After it, the original date is checked again instead of being promised.
 const given=yes?[f.confirmsSummary?messages[f.confirmsSummary.message].time:page.approvedAt,proof?page.content.time:''].filter(Boolean).sort().at(-1)??'':'';
 const missed=!!cutoff?.sameDay&&given>cutoff.sameDay,newDue=page.newDue||'';
 if(missed){
  check('due','הפקה','עמידה במועד',`האישור של הלקוח הגיע ב־${given}, אחרי המועד האחרון (${cutoff.text}). עדיין אפשר לעמוד במועד של ${the}, ${record.due}?`,[
   {label:'עדיין אפשר',ok:true,value:'ההפקה אישרה שעומדים במועד'},
   {label:'להציע מועד חדש',ok:false,resume:'הלקוח אישר את המועד החדש',set:2,value:`הוצע מועד חדש: ${newDue}`,text:`האישור הגיע אחרי המועד האחרון, ולכן ${the} לא תהיה מוכנה ב${record.due}. המועד החדש שההפקה אישרה הוא ${newDue}. זה מתאים לך?`,then:'מחכים שהלקוח יאשר את המועד החדש.'},
   {label:'',hidden:true,ok:true,value:`מועד חדש, הלקוח אישר: ${newDue}`}]);
  const c=checks.at(-1),a=c.options[answers.due];rows.push({id:'due',label:c.label,ok:!!a?.ok,value:a?.value??teamWaits[c.team]});
 }

 const no=checks.map(c=>({id:c.id,...c.options[answers[c.id]]})).filter(a=>a.ok===false),refused=no.find(a=>a.final)??no[0],
  // A final no to the only request ends it. With other requests in the same order, a person takes over.
  ends=!!refused?.final&&(refused.id==='late'||card.kinds.length===1),person=handed&&!closed,to=picked??(refused?checks.find(c=>c.id===refused.id).team:card.owners[0]),missing=rows.some(r=>r.fromCustomer),pending=checks.find(c=>answers[c.id]===undefined);
 const last=messages.length>1,delivers=card.owners.length===1&&card.owners[0]==='שירות';
 const finish=delivers?'לעדכן את המשלוחים':'להעביר להדפסה';
 const rest=refused?.final&&!ends?card.got.filter((_,i)=>card.kinds[i]!==TURNED[refused.id][0]):[];
 let next;
 if(closed)next={type:'done',text:!change?'התשובה אושרה.':ends?'הבקשה נסגרה בלי שינוי.':refused?'הטיפול הסתיים.':delivers?'המסירה עודכנה.':'ההזמנה עברה להדפסה.'};
 else if(person)next={type:'handed',team:to,to,text:'ההזמנה נשארת פתוחה עד שמישהו מסמן שהטיפול הסתיים.'};
 // The rest of the order goes on after a refusal, so the customer hears about it too.

 else if(undecided.length)next={type:'choose',id:undecided[0].id,title:'צריך החלטה של אדם',text:undecided[0].text??`בשיחה יש שתי תשובות שונות לגבי ${undecided[0].label}, ולא כתוב שזה תיקון. מה נכון?`,options:undecided[0].options.map(o=>o.label)};
 else if(refused)next=waiting?{type:'wait',text:refused.then+(rest.length?` עוד צריך לטפל בשאר הבקשה: ${and(rest)}.`:''),...(rest.length?{resume:{id:refused.id,label:'להמשיך עם שאר הבקשה',skip:true},close:`להעביר לטיפול של ה${to}`}:refused.resume?{resume:{id:refused.id,label:refused.resume,set:refused.set},...(refused.id==='due'?{close:`להעביר לטיפול של ה${to}`}:{})}:{close:`להעביר לטיפול של ה${to}`})}:{type:'draft',what:'refuse',ends,text:hi+refused.text+(rest.length?` בשאר הבקשה ממשיכים לטפל: ${and(rest)}.`:'')};
 else if(missing)next=waiting?{type:'wait',text:'מחכים לתשובה של הלקוח.'}:{type:'draft',what:'ask',text:!change?`${hi}נבדוק ונעדכן. ${ask.join(' ')}`:last?`${hi}תודה. כדי להתקדם חסר לנו עוד משהו. ${ask.join(' ')}`:card.draft.replace(/^היי, /,hi)};
 else if(pending)next={type:'check',id:pending.id,team:pending.team,primary:pending.id==='file'&&faults.length?1:0,title:`שאלה ל${pending.team}`,text:pending.question,options:pending.options.filter(o=>!o.hidden).map(o=>o.label)};
 else if(!change)next={type:'draft',what:'answer',text:hi+checks[0].options[answers.state].text};
 else if(!summed)next=waiting?{type:'wait',text:'מחכים לאישור של הלקוח.'}:{type:'draft',what:'confirm',text:`${hi}בדקנו, ואפשר לשנות. לסיכום, ב${the}: ${and(card.got.map(g=>g==='לעדכן את הקובץ'?'להדפיס לפי הקובץ החדש':g.replace(/ להזמנה$/,'')))}.${answers.spec===0&&specText?` ${v('additionalProduct')??'המוצר הנוסף'}: ${specText}.`:''} זה נכון?`};
 else if(!yes)next={type:'wait',content:true,text:'הסיכום אושר. מחכים שהלקוח יאשר שקרא ובדק את הקובץ עצמו.'};
 else next={type:'finish',label:finish,text:'כל הפרטים סגורים. קוראים את הבריף, ואז אדם מבית הדפוס מאשר. המערכת אף פעם לא מאשרת.'};
 const dead=!refused?.final?[]:ends?['quantity','fix','extra','delivery']:[TURNED[refused.id][1]];
 for(const r of rows)if(dead.includes(r.id)&&!r.off)refuse(r);
 // Questions about a request that will not happen are not open any more.
 if(rest.length)for(const r of rows)if(TURNED[refused.id][2].includes(r.id)&&!r.ok){r.off=true;if(answers[r.id]===undefined)r.value='כבר לא צריך'}
 if(person){const still=rows.filter(r=>!r.ok&&!r.off).map(r=>r.label);if(change&&still.length){next.open=still;next.text+=` עוד פתוח: ${still.join(', ')}.`}}
 if(ends)for(const id of ['confirm','content']){const i=rows.findIndex(r=>r.id===id);if(i>=0)rows.splice(i,1)}
 const left=ends?closed?0:1:rows.filter(r=>!r.ok&&!r.off).length;

 // The summary is what an edited draft is compared with. The rest of the message is a reminder and may be dropped.
 if(next.what==='answer'||next.what==='refuse'&&(refused.final||refused.id==='due')){next.bind=true;next.core=next.text}
 if(next.what==='confirm'){next.bind=true;next.core=next.text;next.text+=(proof?`\nצריך גם אישור ש${reading}. אפשר לאשר אותו בדף ההזמנה.`:'')+until('את האישור').replace(' ','\n')}
 if(next.what==='ask')next.text+=until('את הפרטים ואת האישור');
 // The brief the floor works by. Every line says where it came from, and whatever is still open stays on it as open.
 function briefOf(){
  const said=r=>r.range&&r.at!==undefined?`${name||'הלקוח'}${messages[r.at].time?`, ${messages[r.at].time}`:''}: ״${messages[r.at].text.slice(...r.range).trim()}״`:'';
  const settled=clash.filter(c=>choices[c.id]!==undefined),chosen=c=>c.options[choices[c.id]].label;
  const agreed=rows.filter(r=>r.ok&&['quantity','fix','extra','delivery'].includes(r.id)).map(r=>{
   const c=settled.find(c=>(c.row??c.id)===r.id),move=r.id==='delivery';
   const granted=!move||checks.filter(c=>['ready','ship'].includes(c.id)).every(c=>c.options[answers[c.id]]?.ok);
   return {label:r.label,value:r.value,source:r.id==='quantity'&&page.quantity?'הלקוח עדכן בדף ההזמנה':c&&c.id!=='base'?`אדם מבית הדפוס בחר: ${chosen(c)}`:said(r),...(granted?{}:{skip:true})}}).filter(r=>!r.skip);
  const signed=checks.filter(c=>c.options[answers[c.id]]?.ok).map(c=>({label:c.label,value:c.id==='spec'?'הכול ידוע':c.options[answers[c.id]].value,source:c.team+(c.id==='file'&&page.file?`, לפי ${page.file}`:'')}));
  if(summed)signed.push({label:'אישור של הלקוח',value:'הסיכום אושר',source:said(rows.find(r=>r.id==='confirm'))||(page.approved?'הלקוח אישר בדף ההזמנה':'אדם מבית הדפוס סימן שהלקוח אישר')});
  if(proof&&read)signed.push({label:'תוכן הקובץ',value:'הלקוח קרא ובדק',source:(page.content.by==='page'?'הלקוח אישר בדף ההזמנה':'אדם מבית הדפוס סימן שהלקוח אישר בכתב')+(page.content.time?`, ${page.content.time}`:'')});
  if(closed&&approval)signed.push({label:delivers?'אישור העדכון':'אישור להדפסה',value:approval.name,source:`אדם מבית הדפוס, ${approval.time}`});
  const open=rows.filter(r=>!r.ok&&!r.off).map(r=>({label:r.label,value:r.value,who:r.clash?'אדם מבית הדפוס':r.id==='due'&&answers.due===1?'הלקוח':checks.find(c=>c.id===r.id)?.team??'הלקוח'}));
  const care=[];
  for(const r of rows)if(r.off&&['quantity','extra','delivery'].includes(r.id))care.push(`${r.label}: ${r.value}.`);
  if(page.quantity&&record&&asked&&(asked==='additional'?page.quantity.value<=record.quantity:asked==='reduction'?page.quantity.value>=record.quantity:false))care.push(`הלקוח ביקש ${asked==='additional'?'להוסיף':'להפחית'}, ובדף ההזמנה כתב ${num.format(page.quantity.value)} בסך הכול, ${asked==='additional'?'לא יותר':'לא פחות'} מ־${num.format(record.quantity)} שבהזמנה.`);
  if(person)care.push(`ההזמנה מחכה לטיפול של ${to}.`);
  if(edited.length)care.push(`הנוסח של ${and(edited.map(w=>w==='confirm'?'הסיכום':'ההודעה ללקוח'))} נערך ביד, ואדם סימן שהתוכן זהה להזמנה.`);
  if(missed)care.push(`האישור הגיע ב־${given}, אחרי המועד האחרון (${cutoff.text}). ${answers.due===0?'ההפקה אישרה שעדיין עומדים במועד.':answers.due===2?`המועד החדש: ${newDue}.`:'המועד עוד לא מאושר.'}`);
  if(answers.press===1&&answers.late===0)care.push('ההדפסה התחילה לפני השינוי. לפני שממשיכים, לבדוק מה כבר הודפס ולפי איזה קובץ.');
  if(f.uniformity)care.push(v('uniformity')==='same'?'הלקוח דורש שכל העותקים יהיו זהים.':'ללקוח מתאים שהעותקים יתחלקו בין שתי גרסאות.');
  for(const c of settled)if(c.id==='base')care.push(`הלקוח זכר ${num.format(said0)}, ובהזמנה היה רשום ${num.format(record.quantity)}. אדם בחר: ${chosen(c)}.`);
  if(checks.some(c=>c.id==='file')){
   care.push('הגרסה הקודמת של הקובץ לא בתוקף.');
   if(answers.file===0)for(const r of report)if(r.level!=='ok')care.push(`${r.level==='bad'?'הגרפיקה אישרה למרות הממצא':'כדאי לבדוק בקובץ'}: ${r.text}.`);
  }
  return {heading:delivers?'בהזמנה':'להדפסה',title:delivers?'בריף למסירה':'בריף להדפסה',final:!left,done:closed,number,name,job,agreed,signed,open,care,
   state:closed?(delivers?'המסירה עודכנה לפי הבריף הזה':'ההזמנה עברה להדפסה לפי הבריף הזה'):!left?'כל הפרטים סגורים, מחכה לאישור של אדם':`טיוטה, ${delivers?'עוד לא לעדכן':'לא להדפיס'} לפיה`};
 }

 // The same order as the customer sees it: what waits for them, what the shop is checking, and one approval.
 let customer=null;
 if(change&&number){
  const open0=!closed&&!refused?.final,list=[],amountRow=rows.find(r=>r.id==='quantity'),open=!closed&&!refused?.final;
  if(amountRow){
   const prev=v('previousQuantity'),op=v('quantityKind'),q=v('requestedQuantity'),total=prev!==null||!['additional','reduction'].includes(op);
   const total0=prev!==null&&q!==null?(op==='additional'?prev+q:op==='reduction'?prev-q:q):q;
   list.push({label:'הכמות',state:amountRow.off?'off':amountRow.ok?'ok':'you',value:amountRow.off?amountRow.value.replace('ביקשו','ביקשת'):amountRow.ok?amountRow.value:amountRow.clash==='base'?`בהזמנה רשום ${num.format(record.quantity)}, וכתבת ${num.format(said.value)}`:amountRow.clash?`כתבת שתי כמויות שונות: ${clash.find(c=>c.id===amountRow.clash)?.options.slice(0,2).map(o=>o.label).join(' או ')??''}`:'צריך מספר מדויק',
    edit:open&&!amountRow.off?{kind:total?'total':op,label:total?'כמה צריך בסך הכול':op==='additional'?'כמה להוסיף':'כמה להפחית',current:amountRow.ok?(total?total0:q):null,base:record?.quantity??null,unit:record?.unit??'',asked}:null});
  }
  for(const r of rows.filter(r=>['fix','extra','delivery','what'].includes(r.id)))list.push({label:r.id==='fix'?'התיקון שביקשת':r.label,state:r.off?'off':r.ok?'ok':'you',value:r.ok||r.off?r.value:'חסרים פרטים, אפשר לכתוב לנו בשיחה'});
  if(checks.some(c=>c.id==='file'))list.push(answers.file===0?{label:'הקובץ',state:'ok',value:faults.length?'הגרפיקה אישרה את הקובץ למרות הממצא':'נבדק ומוכן להדפסה',note:page.file,...(faults.length?{report}:{})}:
   page.file&&answers.file===undefined&&faults.length?{label:'הקובץ',state:'you',value:page.file,note:'אפשר לצרף קובץ מתוקן, או לחכות לתשובה של הגרפיקה',report,file:open}:
   page.file&&answers.file===undefined?{label:'הקובץ',state:'us',value:page.file,note:'הגיע, הגרפיקה בודקת',report,file:open}:
   {label:'הקובץ',state:'you',value:answers.file===1?'צריך קובץ אחר':'מחכים לקובץ המתוקן',note:answers.file===1?'הגרפיקה בדקה, ואי אפשר להדפיס את הקובץ הקודם':'הוא נבדק מיד כשמצרפים אותו',...(answers.file===1?{report}:{}),file:open});
  if(checks.some(c=>c.id==='spec'))list.push({label:'פרטי המוצר הנוסף',state:answers.spec===0?'ok':answers.spec===1?'you':'us',value:answers.spec===0?specText||'הכול ידוע':answers.spec===1?'חסרים גודל, נייר או קובץ. אפשר לכתוב לנו בשיחה':'המכירות בודקות אם חסר משהו'});
  if(checks.some(c=>c.id==='xfile'))list.push({label:'קובץ המוצר הנוסף',state:answers.xfile===0?'ok':answers.xfile===1?'you':'us',value:answers.xfile===0?'נבדק ומוכן להדפסה':answers.xfile===1?'צריך קובץ אחר. אפשר לשלוח אותו בשיחה':'הגרפיקה בודקת'});
  const ours=checks.filter(c=>!['file','spec','xfile','due'].includes(c.id)),done=ours.every(c=>c.options[answers[c.id]]?.ok),no=!!refused?.final;
  if(ours.length)list.push({label:'הבדיקה של בית הדפוס',state:done?'ok':'us',value:no?refused.value:done?'אפשר לבצע':'עוד בודקים'});
 if(read)list.push({label:'תוכן הקובץ',state:'ok',value:'אישרת שקראת ובדקת'});
  if(missed)list.push({label:'המועד',state:answers.due===1?'you':answers.due===undefined?'us':'ok',value:answers.due===1?`הוצע מועד חדש: ${newDue}`:answers.due===2?newDue:answers.due===0?record.due:'האישור הגיע אחרי המועד האחרון, ובית הדפוס בודק אם עדיין אפשר לעמוד במועד'});
  const mine=list.filter(r=>r.state==='you').length,offer=answers.due===1&&waiting&&!closed&&!person;
  const asking=summed||waiting&&before;
  customer={rows:list,approve:before&&asking&&!yes&&!closed&&!person,summed,summary:before?and(card.got):'',offer:offer?newDue:'',
   content:proof&&!read?`קראתי ובדקתי ${fixed&&f.revisionPage?files.replace(`עמוד ${v('revisionPage')}`,fixed.value):files}. אפשר להדפיס.`:'',
   until:cutoff&&!yes&&open0?passed?`המועד האחרון (${cutoff.text}) כבר עבר. אחרי האישור נבדוק מחדש את מועד ההזמנה.`:`כדי לעמוד במועד, צריך ממך הכול עד ${cutoff.text}.`:'',
   title:closed?next.text.slice(0,-1):person?'בית הדפוס יחזור אליך':offer?'צריך לאשר מועד חדש':yes?missed&&!checks.at(-1).options[answers.due]?.ok?'אישרת. בית הדפוס בודק את המועד':'אישרת. בית הדפוס ממשיך מכאן':summed?'נשאר לאשר את הקובץ':before&&asking?'הכול מוכן, נשאר לאשר':before?'בית הדפוס בודק, אין צורך לעשות כלום':no?ends?'אי אפשר לבצע את השינוי':'בית הדפוס יחזור אליך':mine===1?'דבר אחד מחכה לך':mine===2?'שני דברים מחכים לך':mine?`${mine} דברים מחכים לך`:'בית הדפוס בודק, אין צורך לעשות כלום'};
 }

 // The job card: how many to print in the end, and the facts the floor works by. Only for orders the shop's system knows.
 let job=null;
 if(record){
  const off=id=>!!rows.find(r=>r.id===id)?.off,overQ=off('quantity'),overX=off('extra'),over=ends,amountRow=rows.find(r=>r.id==='quantity'),base=v('previousQuantity')??record.quantity,q=v('requestedQuantity'),op=v('quantityKind');
  const total=op==='additional'?base+q:op==='reduction'?base-q:q,same={value:num.format(record.quantity),unit:record.unit,how:change?'בלי שינוי':''};
  const nums=[!amountRow||overQ?same:!amountRow.ok?{open:'הכמות עוד לא סגורה',how:amountRow.clash==='base'?amountRow.value:`${num.format(record.quantity)} בהזמנה, והשינוי עוד לא ברור`}:
   {value:num.format(total),unit:record.unit,how:op==='total'?`במקום ${num.format(record.quantity)}`:base!==record.quantity?`לפי ${num.format(base)} שכתב הלקוח, ${op==='additional'?'ועוד':'פחות'} ${num.format(q)}. בהזמנה היה רשום ${num.format(record.quantity)}`:`${num.format(base)} בהזמנה, ${op==='additional'?'ועוד':'פחות'} ${num.format(q)}`}];
  const facts=record.facts.map(([label,value])=>({label,value})),extra=rows.find(r=>r.id==='extra'),move=rows.find(r=>r.id==='delivery');
  if(extra&&!overX){
   const unit=v('additionalProduct')??'מוצר נוסף';
   nums.push(extra.ok?{value:num.format(v('additionalProductQuantity')),unit,how:'נוסף להזמנה'}:{open:unit,how:'הכמות חסרה'});
   facts.push({label:unit,value:answers.spec===0?specText||'גודל, נייר וקובץ ידועים':'חסרים גודל, נייר וקובץ',bad:answers.spec!==0});
  }
  const agreed=move&&!off('delivery')&&checks.filter(c=>['ready','ship'].includes(c.id)).every(c=>c.options[answers[c.id]]?.ok),due=record.due+(record.time?`, ${record.time}`:'');
  facts.push({label:'מועד',...(missed&&answers.due===2?{value:newDue,note:`עודכן, היה ${due}`}:missed&&answers.due!==0?{value:due,note:answers.due===1?`הוצע ${newDue}, הלקוח עוד לא אישר`:'האישור הגיע באיחור, ההפקה בודקת מחדש',bad:true}:!move||off('delivery')?{value:due}:agreed?{value:hour?`${record.due}, ${hour}`:move.value,note:hour?`עודכן, היה ${record.time}`:`במקום ${due}`}:{value:due,note:`ביקשו ${hour??move.value}, עוד לא אושר`,bad:true})});
  if(cutoff&&change&&!over)facts.push({label:proof?'קובץ ואישור עד':'אישור עד',value:cutoff.text,...(given?{note:missed?`הגיע באיחור, ב־${given}`:'הגיע בזמן',bad:missed&&answers.due===undefined}:passed?{note:'המועד עבר, והאישור עוד לא הגיע',bad:true}:{})});
  if(checks.some(c=>c.id==='file')&&!over){
   const tries=page.version??0,v2=record.version+(answers.file===0||page.file&&answers.file!==1?Math.max(tries,1):tries+1);
   facts.push({label:'קובץ',...(answers.file===0?{value:`גרסה ${v2}${page.file||page.fileName?`: ${page.file||page.fileName}`:''}`,note:faults.length?'אושרה למרות הממצא':'נבדקה. הגרסה הקודמת לא בתוקף',bad:!!faults.length}:
    {value:page.file&&answers.file!==1?`גרסה ${v2} הגיעה`:`מחכים לגרסה ${v2}`,note:'לא להדפיס לפי הקובץ הקודם',bad:true})});
  }else facts.push({label:extra&&!overX?`קובץ ה${record.unit}`:'קובץ',value:`גרסה ${record.version}: ${record.file}`,note:'נבדקה ואושרה'});
  job={nums,facts};
 }
 const brief=job&&change&&!refused?.final&&!(closed&&refused)?briefOf():null;
 const deadline=cutoff&&change&&!yes&&!closed&&!ends?{text:cutoff.text,soon:!!cutoff.sameDay}:null;
 return {customer,job,brief,deadline,mode:change?'order':'status',kind:card.kind,owners:card.owners,urgent:false,number,rows,left,ignored,fields:f,next,
  title:closed?next.text.slice(0,-1):person?`ההזמנה מחכה ל${to}`:ends?'אי אפשר לבצע, נשאר לעדכן את הלקוח':!left?(change?'הכול סגור':'אפשר לענות'):left===1?'נשאר דבר אחד לסגור':left===2?'נשארו שני דברים לסגור':`נשארו ${left} דברים לסגור`};
}
globalThis.PrintTriage=Object.freeze({triage,order,locate});
})();
