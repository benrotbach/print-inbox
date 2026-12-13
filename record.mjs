// Sends the fictional messages to the model through the local server, three times each,
// and saves the raw answers for the public demo. The demo always shows the first run as it came.
// Replies are sent with the exact question the demo asks before them.
import {readFile,writeFile} from 'node:fs/promises';
import './engine.js';import './triage.js';import './orders.js';
const {order}=globalThis.PrintTriage,base='http://127.0.0.1:4178',RUNS=3;
const info=await (await fetch(base+'/api/info')).json();
const model=process.argv[2]??info.model,file=process.argv[3]??'recordings.js';
const messages=JSON.parse(await readFile(new URL('messages.json',import.meta.url),'utf8'));
const ask=async(id,text,question)=>{
 const runs=[];
 for(let i=0;i<RUNS;i++){
  const res=await fetch(base+'/api/extract',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,fictional:true,model,...(question?{question}:{})})});
  const body=await res.json();
  if(!res.ok){console.error(`Stopped at "${id}": ${body.error}. Nothing was saved.`);process.exit(1);}
  runs.push(Object.fromEntries(Object.entries(body.raw).filter(([,v])=>v!==null)));
 }
 return runs;
};
const items=[];
for(const m of messages){
 const item={...m,runs:await ask(m.id,m.text)};
 const thread=[{text:m.text,raw:item.runs[0]}],answers={},choices={};
 if(m.replies)item.replies=[];
 for(const r of m.replies??[]){
  // Staff questions get their first answer; two colliding quantities get their last option (both together).
  let next;
  while(['check','choose'].includes((next=order({name:m.name,messages:thread,answers,choices,records:globalThis.PRINT_ORDERS}).next).type))
   if(next.type==='check')answers[next.id]=0;else choices[next.id]=next.options.length-1;
  if(next.type!=='draft'){console.log(m.id,'stopped before "'+r.text+'":',next.type);break;}
  const runs=await ask(m.id,r.text,next.text);
  item.replies.push({...r,question:next.text,runs});thread.push({text:r.text,raw:runs[0],question:next.text});
 }
 items.push(item);console.log(m.id,'ok');
}
const data={model,recordedAt:new Date().toISOString(),items};
await writeFile(new URL(file,import.meta.url),'// Written by record.mjs. Real model answers to fictional messages, unedited (empty fields left out).\nglobalThis.PRINT_RECORDINGS='+JSON.stringify(data,null,1)+';\n');
console.log('Saved',file);
