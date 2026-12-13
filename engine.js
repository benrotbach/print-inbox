// Checks every model answer against the customer's own words, and works out dates. No DOM, no network.
(()=>{
'use strict';
// VALIDATION_CORE_BEGIN
const fields=Object.freeze(['requestKind','product','previousQuantity','requestedQuantity','quantityKind','revisionPage','revisionDetail','fileChange','uniformity','deliveryMethod','deliveryDate','deliveryTime','relativeDate','previousDeliveryDate','deliveryTimeShift','additionalProduct','additionalProductQuantity','orderNumber','correctsEarlier','confirmsSummary']);
const empty=()=>Object.fromEntries(fields.map(k=>[k,null]));
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const record=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const oneOf=(v,options)=>options.includes(v);
const pos=(v,max)=>Number.isSafeInteger(v)&&v>0&&v<=max;
const normalized=s=>s.normalize('NFKC').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu,'').replace(/[״“”„«»]/gu,'"').replace(/[׳‘’‚`´]/gu,"'").replace(/[־‐‑‒–—―−]/gu,'-').replace(/\s+/gu,' ').trim();
function quoteForComparison(s){
 let quote=normalized(s);
 while(quote.length>=2&&['"',"'"].includes(quote[0])&&quote[0]===quote.at(-1))quote=quote.slice(1,-1).trim();
 return quote;
}
function dateValid(v){
 if(!record(v)||Object.keys(v).length!==3||!own(v,'day')||!own(v,'month')||!own(v,'year')||!pos(v.day,31)||!pos(v.month,12)||!(v.year===null||(Number.isSafeInteger(v.year)&&v.year>=1900&&v.year<=9999)))return false;
 const d=new Date(Date.UTC(v.year??2000,v.month-1,v.day));return d.getUTCDate()===v.day&&d.getUTCMonth()===v.month-1;
}
const bounded=v=>typeof v==='string'&&v.trim().length>0&&v.length<=240;
const weekdays=Object.freeze(['sunday','monday','tuesday','wednesday','thursday','friday','saturday']);
const relativeDays=Object.freeze(['today','tomorrow','day_after_tomorrow',...weekdays]);
const validRelative=v=>relativeDays.includes(v);
const validShift=v=>record(v)&&Object.keys(v).length===2&&own(v,'direction')&&own(v,'minutes')&&oneOf(v.direction,['earlier','later'])&&pos(v.minutes,525600);
const rules={requestKind:v=>oneOf(v,['change','new_order','price_question','availability_question','status_question','complaint','other']),product:bounded,previousQuantity:v=>pos(v,10000000),requestedQuantity:v=>pos(v,10000000),quantityKind:v=>oneOf(v,['total','additional','reduction']),revisionPage:v=>pos(v,100000),revisionDetail:bounded,fileChange:v=>oneOf(v,['replacement','unchanged','unclear']),uniformity:v=>oneOf(v,['same','split_allowed']),deliveryMethod:v=>oneOf(v,['pickup','delivery']),deliveryDate:dateValid,deliveryTime:v=>typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(v),relativeDate:validRelative,previousDeliveryDate:v=>validRelative(v)||dateValid(v),deliveryTimeShift:validShift,additionalProduct:bounded,additionalProductQuantity:v=>pos(v,10000000)};
const numberWords=new Map([
 [1,'אחד אחת ראשון ראשונה הראשון הראשונה'],[2,'שני שתי שניים שתיים שנים שתים שנייה שניה השני השנייה השניה'],[3,'שלושה שלוש שלישי שלישית השלישי השלישית'],[4,'ארבעה ארבע רביעי רביעית הרביעי הרביעית'],[5,'חמישה חמש חמישי חמישית החמישי החמישית'],[6,'שישה שש שישי שישית השישי השישית'],[7,'שבעה שבע שביעי שביעית השביעי השביעית'],[8,'שמונה שמיני שמינית השמיני השמינית'],[9,'תשעה תשע תשיעי תשיעית התשיעי התשיעית'],[10,'עשרה עשר עשירי עשירית העשירי העשירית'],[20,'עשרים'],[30,'שלושים'],[40,'ארבעים'],[50,'חמישים'],[60,'שישים'],[70,'שבעים'],[80,'שמונים'],[90,'תשעים'],[100,'מאה'],[200,'מאתיים מאתים'],[1000,'אלף'],[2000,'אלפיים אלפים']
].flatMap(([n,words])=>words.split(' ').map(word=>[word,n])));
const numericEvidenceFields=new Set(['previousQuantity','requestedQuantity','revisionPage','additionalProductQuantity']);
const reductionCue=/(?<!\p{L})(?:להוריד|להפחית|לצמצם|להקטין|נוריד|תורידו|הורידו|להחסיר|הפחת(?:ה|נו)|פחות)(?!\p{L})/u;
const additionCue=/(?<!\p{L})(?:להוסיף|תוסיפו|נוסיף|הוסיפו|להגדיל|תגדילו|להעלות|תוספת|נוספ(?:ים|ות)|עוד|יותר)(?!\p{L})/u;
const usagePrefix=/^[והבכלמש]+-?$/u;
function wordNumber(word){
 for(let i=0;i<word.length;i++){
  if(i&&!usagePrefix.test(word.slice(0,i)))break;
  if(numberWords.has(word.slice(i)))return numberWords.get(word.slice(i));
 }
 return undefined;
}
function hasNumberEvidence(snippet,expected){
 const digitTokens=snippet.matchAll(/(?<![\p{L}\p{N}.,/:])(?:[והבכלמש]+-?)?(\d{1,3}(?:,\d{3})+|\d+)(?![\p{L}\p{N}]|[.,/:]\d)/gu);
 for(const [,token] of digitTokens)if(Number(token.replace(/,/g,''))===expected)return true;
 const words=snippet.replace(/\p{M}/gu,'').match(/(?<![\p{L}\p{N}])\p{L}+(?![\p{L}\p{N}])/gu)||[];
 return words.some(word=>wordNumber(word)===expected);
}
function wholeNumericQuote(original,snippet){
 const startsDigit=/^\d/u.test(snippet), startsPrefixedDigit=/^[והבכלמש]+-?\d/u.test(snippet), endsDigit=/\d$/u.test(snippet);
 const standaloneWord=wordNumber(snippet.replace(/\p{M}/gu,''))!==undefined;
 for(let i=original.indexOf(snippet);i!==-1;i=original.indexOf(snippet,i+1)){
  const left=original.slice(0,i),right=original.slice(i+snippet.length);
  const leftToken=left.replace(/\p{M}/gu,'').match(/[\p{L}\p{N}]+-?$/u)?.[0];
  if((startsDigit||startsPrefixedDigit||standaloneWord)&&leftToken&&!usagePrefix.test(leftToken)&&!leftToken.endsWith('-'))continue;
  if((startsDigit||startsPrefixedDigit||standaloneWord)&&/\p{N}-$/u.test(left))continue;
  if(startsDigit&&/[0-9][.,/:]$/u.test(left))continue;
  if(endsDigit&&/^(?:[\p{L}\p{N}]|[.,/:][0-9])/u.test(right))continue;
  if(standaloneWord&&/^[\p{L}\p{M}\p{N}]/u.test(right))continue;
  return true;
 }
 return false;
}
const orderId=v=>typeof v==='string'&&/^[0-9]{1,12}$/u.test(v);
const marker=v=>v===true;
Object.assign(rules,{orderNumber:orderId,correctsEarlier:marker,confirmsSummary:marker});
const orderLabel=/(?:מספר\s+(?:ה)?הזמנה|(?:ה)?הזמנה(?:\s+(?:מס(?:פר|["'])|שלי))?)/u;
const orderIdQuestion=/(?:(?:מה|איזה|שלח(?:ו|י)?|תשלח(?:ו|י)?|אפשר לקבל|נא לציין|אפשר לציין|יש לך)\s+(?:לנו\s+)?(?:את\s+)?(?:מספר|מס["'])\s+(?:ה)?הזמנה|^(?:מספר|מס["'])\s+(?:ה)?הזמנה\s*\?$)/u;
function orderEvidence(original,snippet,id,question){
 const token=new RegExp(`(?<![\\p{L}\\p{N}])${id}(?![\\p{L}\\p{N}]|[.,/:-]\\d)`,'u');
 if(!token.test(snippet)||!wholeNumericQuote(original,snippet))return false;
 const label=new RegExp(`(?<!\\p{L})[ובלמשכ]{0,2}${orderLabel.source}\\s*(?:[:#=-]\\s*)?(?:הוא\\s+)?${id}(?![\\p{L}\\p{N}]|[.,/:-]\\d)`,'u');
 return label.test(original)||(orderIdQuestion.test(question)&&new RegExp(`^(?:כן[,.]?\\s+)?#?${id}(?:[.!,;]\\s|[.!]?$)`,'u').test(original));
}
const correctionCue=/(?<!\p{L})(?:ו?(?:בעצם|טעיתי|טעינו|התכוונתי|התכוונו|מתקן|מתקנת|מתקנים)|(?:רק\s+)?תיקון\s+למה\s+ש(?:אמרתי|כתבתי)|במקום\s+מה\s+ש(?:אמרתי|כתבתי))(?!\p{L})/u;
const summaryQuestion=/(?:(?:זה|הכל|הכול|הסיכום)\s+(?:נכון|מדויק|מאושר)|(?:נכון|מדויק|מאושר)\s*\?|(?:אפשר|ניתן|אפשר בבקשה)\s+לאשר\s+(?:את\s+)?(?:הסיכום|הפרטים)|(?:אתה מאשר|את מאשרת|אתם מאשרים)\s+(?:את\s+)?(?:הסיכום|הפרטים)|(?:לסיכום|סיכום|נסכם)[^?]*\?)/u;
const affirmativeSummary=/^(?:כן|נכון|מדויק|בדיוק|מאשר(?:ת|ים)?(?:\s+את\s+(?:הסיכום|הפרטים))?|זה\s+(?:נכון|מדויק)|הכ(?:ו)?ל\s+נכון)(?:[,.!]?\s+(?:נכון|מדויק|בדיוק|מאשר(?:ת|ים)?(?:\s+את\s+(?:הסיכום|הפרטים))?|זה\s+(?:נכון|מדויק)|תודה(?: רבה)?|מעולה|מצוין|אפשר\s+להתקדם|הכ(?:ו)?ל\s+נכון))*[.!]?$/u;
function validateExtraction({text,input,fields:proposed,question}={}){
 const verified=empty(), ignored=[];
 const original=typeof text==='string'?normalized(text):'';
 const context=typeof question==='string'&&question.length<=1000?normalized(question):'';
 const box=input??proposed;
 if(!record(box))return {fields:verified,ignored};
 for(const key of fields){
  const entry=own(box,key)?box[key]:null;
  if(entry===null||entry===undefined)continue;
  if(!record(entry)||!own(entry,'value')||!own(entry,'evidence')||!rules[key](entry.value)||typeof entry.evidence!=='string'||entry.evidence.length>500){ignored.push(key);continue;}
  const snippet=quoteForComparison(entry.evidence);
  const incompatibleAddition=key==='quantityKind'&&entry.value==='additional'&&((reductionCue.test(snippet)&&!additionCue.test(snippet))||(reductionCue.test(original)&&!additionCue.test(original)));
  if(!snippet||!original.includes(snippet)||incompatibleAddition||(numericEvidenceFields.has(key)&&(!hasNumberEvidence(snippet,entry.value)||!wholeNumericQuote(original,snippet)))){ignored.push(key);continue;}
  if((key==='orderNumber'&&!orderEvidence(original,snippet,entry.value,context))||(key==='correctsEarlier'&&!correctionCue.test(snippet))||(key==='confirmsSummary'&&(!summaryQuestion.test(context)||!affirmativeSummary.test(original)||!affirmativeSummary.test(snippet)))){ignored.push(key);continue;}
  const v=entry.value;
  verified[key]={value:dateValid(v)?{day:v.day,month:v.month,year:v.year}:validShift(v)?{direction:v.direction,minutes:v.minutes}:typeof v==='string'?v.trim():v,evidence:entry.evidence,source:'extracted'};
 }
 return {fields:verified,ignored};
}
// VALIDATION_CORE_END
function receiptClock(receivedAt,timeZone){
 if(typeof receivedAt!=='string'||!receivedAt||typeof timeZone!=='string'||!timeZone)return null;
 const received=new Date(receivedAt);
 if(!Number.isFinite(received.getTime()))return null;
 try{
  return Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone,calendar:'gregory',numberingSystem:'latn',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(received).filter(p=>p.type!=='literal').map(({type,value})=>[type,+value]));
 }catch{return null;}
}
function calculatedDate(relative,clock,time=null){
 if(!relative||!clock)return null;
 const weekday=weekdays.indexOf(relative.value);
 let delta={today:0,tomorrow:1,day_after_tomorrow:2}[relative.value];
 if(weekday>=0){
  const currentWeekday=new Date(Date.UTC(clock.year,clock.month-1,clock.day)).getUTCDay();
  delta=(weekday-currentWeekday+7)%7;
  if(delta===0&&time){const [hour,minute]=time.value.split(':').map(Number);if(clock.hour*3600+clock.minute*60+clock.second>hour*3600+minute*60)delta=7;}
 }
 if(delta===undefined)return null;
 const day=new Date(Date.UTC(clock.year,clock.month-1,clock.day+delta));
 return {value:{day:day.getUTCDate(),month:day.getUTCMonth()+1,year:day.getUTCFullYear()},evidence:relative.evidence,source:'calculated'};
}
function resolveMissingYear(date,time,clock){
 if(!date||date.value.year!==null||!clock)return date;
 const {day,month}=date.value;
 const now=Date.UTC(clock.year,clock.month-1,clock.day,clock.hour,clock.minute,clock.second);
 const [hour,minute]=time?time.value.split(':').map(Number):[23,59];
 for(let year=clock.year;year<=Math.min(9999,clock.year+8);year++){
  const candidate={day,month,year};
  if(dateValid(candidate)&&Date.UTC(year,month-1,day,hour,minute,time?0:59)>=now)return {...date,value:candidate,source:'calculated'};
 }
 return date;
}
const equivalentProducts=new Map(Object.entries({כוסות:'כוס',חוברות:'חוברת',מחברות:'מחברת',מעטפות:'מעטפה',מדבקות:'מדבקה',תוויות:'תווית',חולצות:'חולצה',דגלים:'דגל',שלטים:'שלט',פנקסים:'פנקס',סימניות:'סימנייה',סימניה:'סימנייה',כרטיסים:'כרטיס',תיקים:'תיק',פליירים:'פלייר'}));
function sameValue(key,a,b){
 if(key==='product'){
  const canonical=v=>normalized(v).split(' ').map(word=>{const bare=word.replace(/^ה(?=\p{L}{2})/u,'');return equivalentProducts.get(bare)??bare;}).join(' ');
  return canonical(a)===canonical(b);
 }
 return JSON.stringify(a)===JSON.stringify(b);
}
function mergeThread(messages){
 const merged=empty(), conflicts=[], ignored=[];
 delete merged.correctsEarlier;
 const quantityFields=['requestedQuantity','quantityKind'];
 const dateFields=['deliveryDate','relativeDate'];
 messages.forEach(({text,raw,question},message)=>{
  const validated=validateExtraction({text,input:raw,question});
  for(const field of validated.ignored)ignored.push({field,message});
  const next=validated.fields, correction=next.correctsEarlier?.value===true;
  let changed=false;
  const conflict=(field,prior,entry)=>{conflicts.push({field,current:prior.value,proposed:entry.value,message,evidence:entry.evidence});changed=true;};
  const set=(key,entry,prior=merged[key])=>{
   if(prior&&sameValue(key,prior.value,entry.value))return;
   merged[key]={...entry,message,...(prior?{updated:true,previousValue:prior.value}:{})};changed=true;
  };
  const quantityConflict=quantityFields.some(key=>next[key]&&merged[key]&&!sameValue(key,merged[key].value,next[key].value));
  if(quantityConflict&&!correction){
   for(const key of quantityFields)if(next[key]&&merged[key]&&!sameValue(key,merged[key].value,next[key].value))conflict(key,merged[key],next[key]);
  }else for(const key of quantityFields)if(next[key])set(key,next[key]);
  for(const key of dateFields){
   const entry=next[key];if(!entry)continue;
   const other=dateFields.find(field=>field!==key), prior=merged[key]??merged[other];
   if(merged[other]&&merged[other].message!==message){
    if(!correction){conflict(key,prior,entry);continue;}
    merged[other]=null;set(key,entry,prior);continue;
   }
   if(prior&&merged[key]&&!sameValue(key,prior.value,entry.value)&&!correction)conflict(key,prior,entry);
   else set(key,entry,merged[key]);
  }
  for(const key of fields){
   if(['correctsEarlier','confirmsSummary',...quantityFields,...dateFields].includes(key)||!next[key])continue;
   const entry=next[key], prior=merged[key];
   if(key==='requestKind'){
    if(prior?.value==='complaint'||(prior?.value==='change'&&['other','status_question'].includes(entry.value)))continue;
    if(entry.value==='complaint'){set(key,entry);continue;}
   }
   if(prior&&!sameValue(key,prior.value,entry.value)&&!correction)conflict(key,prior,entry);
   else set(key,entry);
  }
  if(changed)merged.confirmsSummary=null;
  if(next.confirmsSummary&&(!changed||message===0))merged.confirmsSummary={...next.confirmsSummary,message};
 });
 return {fields:merged,conflicts,ignored};
}
globalThis.PrintEngine=Object.freeze({fields,validateExtraction,mergeThread,receiptClock,calculatedDate,resolveMissingYear});
})();
