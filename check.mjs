// Every linked file exists, every script parses, and nothing private or secret is in the project.
import {readFileSync,writeFileSync,existsSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
// Script links carry a fingerprint of the file, so a browser never mixes a new page with old cached code.
// `node check.mjs --stamp` updates them.
const print=f=>createHash('sha256').update(readFileSync(f,'utf8').replace(/\r\n/g,'\n')).digest('hex').slice(0,10);
if(process.argv.includes('--stamp')){
 for(const page of ['index.html','case-study.html'])writeFileSync(page,readFileSync(page,'utf8').replace(/(<script src=")([\w-]+\.js)(?:\?v=\w*)?"/g,(_,a,f)=>`${a}${f}?v=${print(f)}"`));
}
const errors=[],skip=new Set(['.git','node_modules']);
const walk=d=>readdirSync(d,{withFileTypes:true}).flatMap(e=>skip.has(e.name)?[]:e.isDirectory()?walk(d+'/'+e.name):[d+'/'+e.name]);
for(const f of walk('.')){
 if(/\.(png|jpe?g|gif|woff2)$/.test(f))continue;
 const s=readFileSync(f,'utf8');
 if(/\bsk-[A-Za-z0-9_-]{20,}/.test(s))errors.push(f+': looks like an API key');
 // The project page has one public contact link. An address anywhere else is a leak.
 if(/[\w.+-]+@[\w-]+\.(com|net|org|co\.il)\b/.test(f==='./case-study.html'?s.replace(/href="mailto:[^"]+"/,''):s))errors.push(f+': contains an email address');
 if(/[A-Z]:[\\/]Users[\\/]/.test(s))errors.push(f+': contains a personal folder path');
 if(/\.m?js$/.test(f))try{execFileSync(process.execPath,['--check',f],{stdio:'pipe'})}catch{errors.push(f+': syntax error')}
 if(f.endsWith('.html')){
  for(const [,u] of s.matchAll(/(?:src|href)="(?!https?:|mailto:|#|data:)([^"#]+)/g))if(!existsSync(u.split('?')[0]))errors.push(`${f}: missing ${u}`);
  for(const [,u,v] of s.matchAll(/<script src="([\w-]+\.js)(?:\?v=(\w*))?"/g))if(existsSync(u)&&v!==print(u))errors.push(`${f}: ${u} changed, run node check.mjs --stamp`);
  for(const [,u] of s.matchAll(/url\((?!['"]?data:|#)([^)]+)\)/g))if(!existsSync(u))errors.push(`${f}: missing ${u}`);
  if(/(?:src|<link[^>]*href)="https?:[^"]*\.(?:css|js|woff2?|png)\b|fonts\.g(?:oogleapis|static)/.test(s))errors.push(f+': loads something from another site');
  for(const [,js] of s.matchAll(/<script>([\s\S]*?)<\/script>/g))try{new Function(js)}catch(e){errors.push(f+': '+e.message)}
 }
}
if(errors.length){console.error(errors.join('\n'));process.exit(1)}
console.log('ok');
