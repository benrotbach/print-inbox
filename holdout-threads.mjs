// Conversations the instructions and the demo do not contain, three runs each, against the local server.
// Staff questions get their first answer, and every reply is sent with the question the system really asks.
import './engine.js';import './triage.js';
const {order}=globalThis.PrintTriage;
const cases=[
 [['תעשו לי 500 פליירים במקום 400',"מס' הזמנה 3371"],{number:'3371',q:500,op:'total',next:'check'}],
 [['אפשר להוסיף 25 להזמנה של המגנטים?','1904. טעיתי, צריך להוסיף 35'],{number:'1904',q:35,op:'additional',next:'check'}],
 [['יש טעות בשם בעמוד 2 של התפריט','הזמנה 0612. הקובץ עוד לא מוכן, אשלח אותו מחר'],{number:'0612',date:null,next:'check'}],
 [['תורידו 15 חולצות מהזמנה 2208','כן אבל תורידו 20'],{number:'2208',confirmed:false,next:'choose'}],
 [['אפשר לאסוף ביום רביעי במקום ביום חמישי?','הזמנה 7150. בעצם עדיף יום שלישי'],{number:'7150',date:'tuesday',next:'check'}],
 [['מה קורה עם ההזמנה שלי?','אין לי את המספר, היא על שם רותם'],{number:null,next:'draft'}],
 [['תוסיפו 10 להזמנה של השלטים','הטלפון שלי 0500000000'],{number:null,next:'draft'}],
 [['אפשר לדחות את המשלוח ביומיים?','הזמנה 8803','לא, עזבו, תשאירו כמו שהיה'],{number:'8803',confirmed:false,next:'draft'}],
 // Written after the first run, about the two rules that changed because of it
 [['להזמנה 5566 צריך עוד 12 תיקים'],{number:'5566',q:12,op:'additional',next:'check'}],
 [['בעמוד האחרון של הקטלוג, עמוד 24, כתובת האתר לא נכונה','0097, ואני שולחת קובץ חדש בערב'],{number:'0097',date:null,next:'check'}],
 [['אפשר להקטין את ההזמנה ב־50 מעטפות?','כן, 3018. תודה','כן, מדויק'],{number:'3018',q:50,op:'reduction',confirmed:true,next:'finish'}],
 [['הצבע בלוגו לא מדויק, מצרף גרסה חדשה','הזמנה מספר 6402'],{number:'6402',next:'check'}]
];
let ok=0,n=0;
for(const [texts,want] of cases)for(let i=0;i<3;i++){
 const messages=[],answers={};let o;
 for(const text of texts){
  if(messages.length)while((o=order({messages,answers})).next.type==='check')answers[o.next.id]=0;
  const question=messages.length&&o.next.type==='draft'?o.next.text:undefined;
  const res=await fetch('http://127.0.0.1:4178/api/extract',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,fictional:true,...(question?{question}:{})})}),body=await res.json();
  if(!res.ok){console.error(body.error);process.exit(1)}
  messages.push({text,question,raw:body.raw});
 }
 o=order({messages,answers});const v=k=>o.fields[k]?.value??null;
 const got={number:v('orderNumber'),q:v('requestedQuantity'),op:v('quantityKind'),date:v('relativeDate')??v('deliveryDate'),confirmed:!!v('confirmsSummary'),next:o.next.type};
 const bad=Object.keys(want).filter(k=>got[k]!==want[k]);n++;
 if(!bad.length)ok++;else console.log(texts.at(-1),'\n  ',bad.map(k=>`${k}=${JSON.stringify(got[k])}`).join(' '),'rejected:',JSON.stringify(o.ignored.map(x=>[x.field,messages[x.message].raw[x.field]?.evidence])));
}
console.log(`threads ${ok}/${n}`);
