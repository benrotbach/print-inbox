// Every linked file exists, every script parses, and nothing private or secret is in the project.
import {readFileSync,existsSync,readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const errors=[],skip=new Set(['.git','node_modules']);
const walk=d=>readdirSync(d,{withFileTypes:true}).flatMap(e=>skip.has(e.name)?[]:e.isDirectory()?walk(d+'/'+e.name):[d+'/'+e.name]);
for(const f of walk('.')){
 if(/\.(png|jpe?g|gif|woff2)$/.test(f))continue;
 const s=readFileSync(f,'utf8');
 if(/\bsk-[A-Za-z0-9_-]{20,}/.test(s))errors.push(f+': looks like an API key');
 if(/[\w.+-]+@[\w-]+\.(com|net|org|co\.il)\b/.test(s))errors.push(f+': contains an email address');
 if(/[A-Z]:[\\/]Users[\\/]/.test(s))errors.push(f+': contains a personal folder path');
 if(/\.m?js$/.test(f))try{execFileSync(process.execPath,['--check',f],{stdio:'pipe'})}catch{errors.push(f+': syntax error')}
 if(f.endsWith('.html')){
  for(const [,u] of s.matchAll(/(?:src|href)="(?!https?:|#|data:)([^"#]+)/g))if(!existsSync(u))errors.push(`${f}: missing ${u}`);
  for(const [,js] of s.matchAll(/<script>([\s\S]*?)<\/script>/g))try{new Function(js)}catch(e){errors.push(f+': '+e.message)}
 }
}
if(errors.length){console.error(errors.join('\n'));process.exit(1)}
console.log('ok');
