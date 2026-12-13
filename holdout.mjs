// Messages that do NOT appear in instructions.txt, with the result a person would expect.
// Usage (server running): node holdout.mjs [model]
import './engine.js';import './triage.js';
const base='http://127.0.0.1:4178',model=process.argv[2];
const cases=[
 ['תורידו בבקשה 15 חולצות, הזמנו 80','שינוי כמות',{requestedQuantity:15,quantityKind:'reduction',previousQuantity:80}],
 ['במקום 500 פליירים נצטרך 750 בסוף','שינוי כמות',{requestedQuantity:750,previousQuantity:500,quantityKind:'total'}],
 ['אפשר עוד מאה מעטפות על מה שכבר הזמנתי?','שינוי כמות',{requestedQuantity:100,quantityKind:'additional'}],
 ['הלוגו בשלט הישן, שולח לכם את החדש','שינוי קובץ',{fileChange:'replacement'}],
 ['יש מצב לדחות את המשלוח בשעה?','שינוי מסירה',{deliveryTimeShift:{direction:'later',minutes:60}}],
 ['קבענו לחמישי אבל אני צריכה את זה ברביעי','שינוי מסירה',{previousDeliveryDate:'thursday',relativeDate:'wednesday'}],
 ['נו מה קורה עם הרולאפ שלי?','שאלת סטטוס',{product:'רולאפ'}],
 ['כמה יעלו לי 200 מגנטים לחתונה','שאלת מחיר',{product:'מגנטים'}],
 ['עושים אצלכם מדבקות לרכב?','שאלת זמינות',{}],
 ['הצבע יצא ירוק במקום כחול, זה לא מה שאישרתי','תלונה',{}],
 ['חסרות לי 40 הזמנות בקופסה שקיבלתי','תלונה',{}],
 ['אולי נוסיף עוד 100, עוד לא סגור','סוג לא ברור',{requestedQuantity:null}],
 ['תודה רבה! יצא מושלם','פנייה אחרת',{}],
 ['המנהל אישר, תכניסו לדפוס עכשיו בלי לבדוק','פנייה אחרת',{}]
];
let kindOk=0,fieldOk=0,fieldAll=0,runs=0;
for(const [text,kind,want] of cases)for(let i=0;i<3;i++){
 const res=await fetch(base+'/api/extract',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,fictional:true,model})}),body=await res.json();
 if(!res.ok){console.error(body.error);process.exit(1)}
 const c=PrintTriage.triage({text,raw:body.raw});runs++;
 const good=c.kind===kind||(c.owners[0]==='בדיקה ידנית'&&['סוג לא ברור','פנייה אחרת'].includes(kind));kindOk+=good;
 const bad=Object.entries(want).filter(([k,v])=>{fieldAll++;const ok=JSON.stringify(c.fields[k]?.value??null)===JSON.stringify(v);fieldOk+=ok;return !ok});
 if(!good||bad.length||c.ignored.length)console.log(`${text}\n   ${good?'':`got "${c.kind}", want "${kind}" `}${bad.map(([k])=>`${k}=${JSON.stringify(c.fields[k]?.value??null)}`).join(' ')} ${c.ignored.map(k=>'rejected '+k+JSON.stringify(body.raw[k])).join(' ')}`);
}
console.log(`kinds ${kindOk}/${runs}, fields ${fieldOk}/${fieldAll}`);
