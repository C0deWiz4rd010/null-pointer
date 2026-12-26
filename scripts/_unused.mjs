import fs from 'node:fs';import path from 'node:path';
const walk=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(d,e.name)):[path.join(d,e.name)]);
const src=walk('src').filter(f=>/\.ts$/.test(f)&&!/i18n.(en|de)\.ts$/.test(f)).map(f=>fs.readFileSync(f,'utf8')).join('\n');
const keys=[...fs.readFileSync('src/i18n/en.ts','utf8').matchAll(/^\s*'([^']+)':/gm)].map(m=>m[1]);
const dyn=[...src.matchAll(/`([a-zA-Z0-9_.]+)\$\{/g)].map(m=>m[1]).filter(p=>p.includes('.'));
console.log('keys',keys.filter(k=>!src.includes(`'${k}'`)&&!dyn.some(p=>k.startsWith(p))).join(' '));
const css=fs.readFileSync('src/styles.css','utf8');const all=src+fs.readFileSync('index.html','utf8');
const cls=[...new Set([...css.replace(/\/\*[\s\S]*?\*\//g,'').matchAll(/\.([a-zA-Z][\w-]+)(?=[^{}]*\{)/g)].map(m=>m[1]))];
console.log('css', cls.filter(c=>!all.includes(c)).join(' '));
