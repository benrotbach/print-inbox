// First look at a customer's PDF: page size, page count and bleed. Plain code, no model, no network.
// The file is read in the browser and never leaves the computer. A person still approves it.
(()=>{
'use strict';
const MAX_FILE=150e6,MAX_UNPACKED=64e6,MAX_PAGES=5000,MM=25.4/72;
const fail=code=>Object.assign(Error(code),{code});

// ---- A small PDF reader: only the structure that leads to the pages. ----
class Name{constructor(v){this.v=v}}
class Ref{constructor(n){this.n=n}}
const SPACE='\0\t\n\f\r ',STOP=SPACE+'()<>[]{}/%';
class Reader{
 constructor(s,i=0){this.s=s;this.i=i}
 skip(){const s=this.s;for(;;){while(this.i<s.length&&SPACE.includes(s[this.i]))this.i++;if(s[this.i]!=='%')return;while(this.i<s.length&&s[this.i]!=='\n'&&s[this.i]!=='\r')this.i++}}
 word(){const a=this.i;while(this.i<this.s.length&&!STOP.includes(this.s[this.i]))this.i++;return this.s.slice(a,this.i)}
 value(depth=0){
  if(depth>60)throw fail('too_deep');
  this.skip();const s=this.s,c=s[this.i];
  if(c===undefined)throw fail('cut_short');
  if(c==='/'){this.i++;return new Name(this.word().replace(/#([0-9a-f]{2})/gi,(_,h)=>String.fromCharCode(parseInt(h,16))))}
  if(c==='('){let d=0;const a=this.i;do{if(s[this.i]==='\\')this.i++;else if(s[this.i]==='(')d++;else if(s[this.i]===')')d--;this.i++}while(d&&this.i<s.length);return s.slice(a,this.i)}
  if(c==='<'&&s[this.i+1]==='<'){
   this.i+=2;const o=new Map();
   for(;;){this.skip();if(s.startsWith('>>',this.i)){this.i+=2;return o}const k=this.value(depth+1);if(!(k instanceof Name))throw fail('bad_dictionary');o.set(k.v,this.value(depth+1))}
  }
  if(c==='<'){const e=s.indexOf('>',this.i);if(e<0)throw fail('cut_short');const t=s.slice(this.i,e+1);this.i=e+1;return t}
  if(c==='['){this.i++;const a=[];for(;;){this.skip();if(s[this.i]===']'){this.i++;return a}a.push(this.value(depth+1))}}
  const w=this.word();
  if(!w)throw fail('unexpected_character');
  if(/^\d+$/.test(w)){const r=/^[\0\t\n\f\r ]+\d+[\0\t\n\f\r ]+R(?![^\0\t\n\f\r ()<>[\]{}/%])/.exec(s.slice(this.i,this.i+40));if(r){this.i+=r[0].length;return new Ref(+w)}}
  if(/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w))return +w;
  return w==='true'?true:w==='false'?false:w==='null'?null:w;
 }
}
// Keeps whatever was unpacked before an error: some files have stray bytes after the packed data.
async function unpack(bytes){
 const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader(),parts=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX_UNPACKED){await reader.cancel();throw fail('too_big')}parts.push(value)}}
 catch(e){if(e.code==='too_big')throw e}
 const out=new Uint8Array(size);let at=0;for(const p of parts){out.set(p,at);at+=p.length}
 return out;
}
const text=b=>new TextDecoder('latin1').decode(b);

async function readPages(buffer){
 const bytes=new Uint8Array(buffer);
 if(bytes.length>MAX_FILE)throw fail('too_big');
 const s=text(bytes);
 if(!s.slice(0,1024).includes('%PDF-'))throw fail('not_pdf');
 const objects=new Map(),where=new Map(),find=/(?:^|[^\d])(\d+)[\0\t\n\f\r ]+\d+[\0\t\n\f\r ]+obj(?![a-z])|(?:^|[\n\r ])trailer/g;
 let root=null,m;
 const trailer=d=>{if(d.has('Encrypt'))throw fail('locked');if(d.get('Root') instanceof Ref)root=d.get('Root')};
 const packed=[];
 while((m=find.exec(s))){
  const r=new Reader(s,find.lastIndex);let v;
  try{v=r.value()}catch{continue}
  if(m[1]===undefined){if(v instanceof Map)trailer(v);continue}
  find.lastIndex=r.i;objects.set(+m[1],v);where.set(+m[1],m.index);
  if(!(v instanceof Map))continue;
  r.skip();if(!s.startsWith('stream',r.i))continue;
  let a=r.i+6;if(s[a]==='\r')a++;if(s[a]==='\n')a++;
  const n=v.get('Length');let e=typeof n==='number'&&/^[\0\t\n\f\r ]*endstream/.test(s.slice(a+n,a+n+20))?a+n:s.indexOf('endstream',a);
  if(e<0)e=s.length;
  find.lastIndex=e;
  const type=v.get('Type')?.v;
  if(type==='XRef')trailer(v);
  if(type==='ObjStm')packed.push({v,from:a,to:e});
 }
 // Newer files keep the page list inside packed groups of objects.
 for(const {v,from,to} of packed){
  const filter=[v.get('Filter')].flat().filter(Boolean).map(f=>f.v);
  if(filter.length>1||(filter[0]&&filter[0]!=='FlateDecode'))continue;
  const raw=bytes.subarray(from,to),body=text(filter[0]?await unpack(raw):raw),head=new Reader(body),n=v.get('N'),first=v.get('First');
  if(typeof n!=='number'||typeof first!=='number')continue;
  try{
   const list=[];for(let i=0;i<n;i++)list.push([head.value(),head.value()]);
   // A file that was saved again keeps old copies; the later one counts.
   for(const [id,at] of list)if(!(where.get(id)>from))try{objects.set(id,new Reader(body,first+at).value());where.set(id,from)}catch{}
  }catch{}
 }
 const get=v=>{for(let i=0;v instanceof Ref&&i<20;i++)v=objects.get(v.n);return v};
 const isDict=v=>v instanceof Map;
 let top=get(root);
 if(!isDict(top)||!isDict(get(top.get('Pages'))))top=[...objects.values()].filter(o=>isDict(o)&&get(o.get('Type'))?.v==='Catalog').at(-1);
 if(!top)throw fail('unreadable');
 const pages=[],seen=new Set();
 const walk=(ref,kept)=>{
  const node=get(ref);if(!isDict(node)||seen.has(node))return;seen.add(node);
  const now={...kept};for(const k of ['MediaBox','CropBox','Rotate'])if(node.has(k))now[k]=get(node.get(k));
  const kids=get(node.get('Kids'));
  if(Array.isArray(kids)){for(const k of kids)walk(k,now);return}
  if(pages.length>=MAX_PAGES)throw fail('too_big');
  const unit=get(node.get('UserUnit')),u=typeof unit==='number'&&unit>0?unit:1;
  const box=v=>{v=get(v);if(!Array.isArray(v)||v.length<4)return null;const n=v.slice(0,4).map(get);if(!n.every(Number.isFinite))return null;const b=[Math.min(n[0],n[2]),Math.min(n[1],n[3]),Math.max(n[0],n[2]),Math.max(n[1],n[3])].map(x=>x*u*MM);return b[2]>b[0]&&b[3]>b[1]?b:null};
  const media=box(now.MediaBox);if(!media)throw fail('unreadable');
  const trim=box(node.get('TrimBox')),bleed=box(node.get('BleedBox')),page=trim??box(now.CropBox)??media;
  const turned=Math.abs(now.Rotate??0)%180===90,w=page[2]-page[0],h=page[3]-page[1];
  pages.push({w:turned?h:w,h:turned?w:h,
   bleed:trim&&bleed?Math.min(trim[0]-bleed[0],trim[1]-bleed[1],bleed[2]-trim[2],bleed[3]-trim[3]):null});
 };
 walk(top.get('Pages'),{});
 if(!pages.length)throw fail('unreadable');
 const count=get(get(top.get('Pages')).get('Count'));
 if(typeof count==='number'&&count>pages.length)throw fail('cut');
 return pages;
}

// ---- The print checks ----
const sizes={A3:[297,420],A4:[210,297],A5:[148,210],A6:[105,148]};
const near=(a,b,t=1.2)=>Math.abs(a-b)<=t;
const same=(p,[w,h],t)=>near(p.w,w,t)&&near(p.h,h,t);
const num=x=>String(Math.round(x*10)/10);
const called=(w,h)=>{for(const [n,[a,b]] of Object.entries(sizes)){if(same({w,h},[a,b]))return n;if(same({w,h},[b,a]))return n+' לרוחב'}return `${num(w)} על ${num(h)} מ״מ`};

// spec: {size:[w,h] in mm, pages, booklet}
function checkPages(pages,spec){
 const out=[],first=pages[0],want=called(...spec.size),n=pages.length;
 const extra=((first.w-spec.size[0])+(first.h-spec.size[1]))/4;
 // Many files have no marked cut line, only a page that is a few millimetres larger on every side.
 const grown=(first.bleed===null||first.bleed<.1)&&extra>=2&&extra<=6&&near(first.w-spec.size[0],first.h-spec.size[1],.8);
 const dw=first.w-spec.size[0],dh=first.h-spec.size[1],marks=first.bleed===null&&dw>12&&dw<60&&near(dw,dh,3);
 const odd=pages.findIndex(p=>!same(p,[first.w,first.h]));
 if(odd>0)out.push({id:'size',level:'bad',text:`לא כל העמודים באותו גודל. עמוד 1 הוא ${called(first.w,first.h)}, ועמוד ${odd+1} הוא ${called(pages[odd].w,pages[odd].h)}`});
 else if(same(first,spec.size)||grown)out.push({id:'size',level:'ok',text:`הגודל מתאים: ${want}`});
 else if(spec.booklet&&near(first.w,spec.size[0]*2,2)&&near(first.h,spec.size[1],1.2))out.push({id:'size',level:'bad',text:`נראה שיש שני עמודים של ${want} על כל דף. צריך עמודים בודדים`});
 else if(same(first,[spec.size[1],spec.size[0]]))out.push({id:'size',level:'bad',text:`הקובץ שוכב לרוחב, וההזמנה היא ${want} לאורך`});
 else out.push({id:'size',level:'bad',text:`הקובץ בגודל ${called(first.w,first.h)}, וההזמנה היא ${want}`+(marks?'. אם יש בו סימני חיתוך, צריך להגדיר בקובץ את גודל החיתוך (TrimBox)':'')});

 const pagesWord=k=>k===1?'עמוד אחד':k===2?'שני עמודים':`${k} עמודים`;
 if(n===spec.pages)out.push({id:'pages',level:'ok',text:`מספר העמודים מתאים: ${n}`});
 else out.push({id:'pages',level:'bad',text:`בקובץ ${pagesWord(n)}, ובהזמנה ${pagesWord(spec.pages)}${spec.booklet&&n%4?`. בחוברת מספר העמודים חייב להתחלק ב־4`:''}`});

 const least=first.bleed===null?null:Math.min(...pages.map(p=>p.bleed??0));
 if(grown)out.push(extra>=2.8?{id:'bleed',level:'ok',text:`נראה שיש גלישה (בליד) של ${num(extra)} מ״מ מכל צד`}:{id:'bleed',level:'warn',text:`נראה שיש גלישה (בליד) של ${num(extra)} מ״מ בלבד, ובדרך כלל צריך 3`});
 else if(least!==null&&least>=2.8)out.push({id:'bleed',level:'ok',text:`מוגדרת גלישה (בליד) של ${num(least)} מ״מ`});
 else out.push({id:'bleed',level:'warn',text:least>0.1?`מוגדרת גלישה (בליד) של ${num(least)} מ״מ בלבד, ובדרך כלל צריך 3`:'לא מוגדרת גלישה (בליד). אם יש צבע או תמונה עד הקצה, הם צריכים להמשיך 3 מ״מ מעבר לקו החיתוך'});
 return out;
}
const problems={cut:'חלק מהעמודים בקובץ חסרים. ייתכן שההעלאה או ההורדה נקטעה, וכדאי לשלוח אותו שוב',not_pdf:'זה לא קובץ PDF',locked:'הקובץ נעול, ולכן אי אפשר לבדוק אותו. אפשר לשמור אותו בלי סיסמה ולנסות שוב',too_big:'הקובץ גדול מדי לבדיקה כאן',unreadable:'לא הצלחנו לקרוא את הקובץ. כדאי לייצא אותו שוב כ־PDF'};
async function checkPdf(buffer,spec){
 try{return checkPages(await readPages(buffer),spec)}
 catch(e){return [{id:'file',level:'bad',code:e.code in problems?e.code:'unreadable',text:problems[e.code]??problems.unreadable}]}
}

// A real, tiny PDF with empty pages, so the demo can show the check without a file of your own.
function samplePdf({size:[w,h],pages,bleed=0}){
 const pt=x=>(x/MM).toFixed(3),objects=['<</Type/Catalog/Pages 2 0 R>>',`<</Type/Pages/Count ${pages}/Kids[${Array.from({length:pages},(_,i)=>`${i+3} 0 R`).join(' ')}]>>`];
 const full=`[0 0 ${pt(w+2*bleed)} ${pt(h+2*bleed)}]`;
 for(let i=0;i<pages;i++)objects.push(`<</Type/Page/Parent 2 0 R/Resources<<>>/MediaBox${full}${bleed?`/BleedBox${full}/TrimBox[${pt(bleed)} ${pt(bleed)} ${pt(w+bleed)} ${pt(h+bleed)}]`:''}>>`);
 let s='%PDF-1.4\n';const at=objects.map((o,i)=>{const a=s.length;s+=`${i+1} 0 obj\n${o}\nendobj\n`;return a}),x=s.length;
 s+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n${at.map(a=>String(a).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<</Size ${objects.length+1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`;
 return new TextEncoder().encode(s).buffer;
}
globalThis.PrintPdf=Object.freeze({readPages,checkPages,checkPdf,samplePdf});
})();
