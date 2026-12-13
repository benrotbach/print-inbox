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

function triage({text,raw,receivedAt=null,timeZone='Asia/Jerusalem'}){
 const {fields:f,ignored}=validateExtraction({text,input:raw});
 const clock=receiptClock(receivedAt,timeZone);
 const v=k=>f[k]?.value??null;
 const facts=[],calc=[];
 const fact=(label,value,entry)=>facts.push({label,value,evidence:entry.evidence,range:span(text,entry.evidence,value)});
 const kind=v('requestKind'),change=kind==='change';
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
 const dated=f.deliveryDate?resolveMissingYear(f.deliveryDate,f.deliveryTime,clock):calculatedDate(f.relativeDate,clock,f.deliveryTime);
 if(dated?.source==='calculated')calc.push({label:'התאריך',value:dateText(dated.value)});

 let card;
 if(change)card=changeCard(f,v,q,op,calc);
 else{
  const base=simple[kind]??unknown;
  const known=[f.requestedQuantity&&'כמות',(f.relativeDate||f.deliveryDate)&&'מתי'].filter(Boolean);
  card={kind:base.kind,owners:base.owners,missing:base.missing.filter(m=>!known.some(k=>m===k||(k==='מתי'&&m.startsWith('מתי')))),draft:base.draft?base.draft(v('product')):null,why:base.why??''};
 }
 // The quote that marks a complaint is the problem itself, so it leads the card.
 if(kind==='complaint'&&!f.revisionDetail)facts.unshift({label:'הבעיה',value:f.requestKind.evidence.replace(/^["'״]+|["'״]+$/g,''),evidence:f.requestKind.evidence,range:locate(text,f.requestKind.evidence)});
 if(f.requestKind)facts.push({label:'סוג הפנייה',value:simple[kind]?.kind??'שינוי בהזמנה',evidence:f.requestKind.evidence,range:locate(text,f.requestKind.evidence)});
 return {...card,urgent:kind==='complaint',facts,calc,ignored,fields:f};
}

function changeCard(f,v,q,op,calc){
 const kinds=[],owners=[],missing=['מספר ההזמנה'],got=[],ask=['מה מספר ההזמנה?'],check=[];
 const part=(kind,owner)=>{kinds.push(kind);if(!owners.includes(owner))owners.push(owner);};
 if(q!==null||op){
  part('שינוי כמות','הפקה');missing.push('האם ההדפסה כבר התחילה');check.push('אם ההזמנה כבר נכנסה להדפסה');
  const after=calc.find(c=>c.label==='אחרי השינוי')?.value;
  if(q===null){got.push('לשנות את הכמות');ask.push('מה הכמות המבוקשת?');missing.push('הכמות המבוקשת');}
  else if(!op){got.push(`לשנות את הכמות (${num.format(q)})`);ask.push(`האם ${num.format(q)} הם תוספת, הפחתה או הכמות הכוללת?`);missing.push('תוספת, הפחתה או סך הכול');}
  else got.push((op==='reduction'?`להפחית ${num.format(q)}`:op==='additional'?`להוסיף ${num.format(q)}`:`לעדכן את הכמות ל־${num.format(q)}`)+(op==='total'?'':' יחידות')+(v('product')?` (${v('product')})`:'')+(after?`, כך שיהיו ${after} בסך הכול`:''));
 }
 if(['replacement','unclear'].includes(v('fileChange'))||f.revisionPage||f.revisionDetail){
  part('שינוי קובץ','גרפיקה');got.push(f.revisionPage?`לתקן את עמוד ${v('revisionPage')}`:'לעדכן את הקובץ');
  ask.push('אפשר לשלוח לנו קובץ סופי מעודכן?');missing.push('קובץ סופי מעודכן','האם הקובץ הקודם כבר ירד לדפוס');check.push('אם הקובץ הקודם כבר ירד לדפוס');
 }
 if(f.additionalProduct||f.additionalProductQuantity){
  part('תוספת להזמנה','מכירות');got.push(`להוסיף ${v('additionalProduct')??'מוצר נוסף'} להזמנה`);
  if(!f.additionalProductQuantity){ask.push(`כמה ${v('additionalProduct')??'יחידות'} צריך, ובאיזה גודל?`);missing.push('כמות וגודל של המוצר הנוסף');}
  missing.push('מחיר למוצר הנוסף');check.push('זמינות ומחיר למוצר הנוסף');
 }
 if(f.deliveryTimeShift||f.deliveryDate||f.relativeDate||f.deliveryTime||f.deliveryMethod||f.previousDeliveryDate){
  part('שינוי מסירה','שירות');
  got.push(f.deliveryTimeShift?`${v('deliveryTimeShift').direction==='earlier'?'להקדים':'לדחות'} את המסירה ${minutesText(v('deliveryTimeShift').minutes)}`:'לשנות את פרטי המסירה');
  if(f.deliveryTimeShift&&!f.deliveryTime)missing.push('השעה שנקבעה במקור');
  missing.push('האם המשלוחים יכולים לעמוד בזה');check.push('מול המשלוחים');
 }
 if(!kinds.length)return {kind:'שינוי בהזמנה',owners:['שירות'],missing:['מספר ההזמנה','מה בדיוק לשנות'],why:'',
  draft:'היי, קיבלנו בקשה לשינוי בהזמנה. מה מספר ההזמנה, ומה צריך לשנות? נבדוק ונחזור עם תשובה.'};
 const and=a=>a.length<2?a.join(''):a.slice(0,-1).join(', ')+' ו'+a.at(-1);
 return {kind:kinds.join(' · '),owners,missing,why:'',
  draft:`היי, קיבלנו את הבקשה ${and(got)}. ${ask.join(' ')} נבדוק ${and(check)}, ונחזור עם תשובה לפני שמשנים משהו.`};
}
globalThis.PrintTriage=Object.freeze({triage,locate});
})();
