// montage: node scripts/_m.mjs out.png height a.png b.png ...
import { chromium } from '@playwright/test'; import { readFileSync } from 'node:fs';
const [out,h,...f]=process.argv.slice(2);
const b=await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] });const p=await b.newPage({viewport:{width:100,height:+h}});
await p.setContent(`<body style="margin:0;background:#888"><div id=a style="display:inline-flex;gap:8px">${f.map(x=>`<img style="height:${h}px" src="data:image/png;base64,${readFileSync(x).toString('base64')}">`).join('')}</div>`);
await p.locator('#a').screenshot({path:out});await b.close();
