// Sends the fictional messages to the model through the local server, three times each,
// and saves the raw answers for the public demo. The demo always shows the first run as it came.
import {readFile,writeFile} from 'node:fs/promises';
const base='http://127.0.0.1:4178',RUNS=3;
const info=await (await fetch(base+'/api/info')).json();
const model=process.argv[2]??info.model,file=process.argv[3]??'recordings.js';
const messages=JSON.parse(await readFile(new URL('messages.json',import.meta.url),'utf8'));
const items=[];
for(const m of messages){
 const runs=[];
 for(let i=0;i<RUNS;i++){
  const res=await fetch(base+'/api/extract',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:m.text,fictional:true,model})});
  const body=await res.json();
  if(!res.ok){console.error(`Stopped at "${m.id}": ${body.error}. Nothing was saved.`);process.exit(1);}
  runs.push(Object.fromEntries(Object.entries(body.raw).filter(([,v])=>v!==null)));
 }
 items.push({...m,runs});console.log(m.id,'ok');
}
const data={model,recordedAt:new Date().toISOString(),items};
await writeFile(new URL(file,import.meta.url),'// Written by record.mjs. Real model answers to fictional messages, unedited (empty fields left out).\nglobalThis.PRINT_RECORDINGS='+JSON.stringify(data,null,1)+';\n');
console.log('Saved',file);
