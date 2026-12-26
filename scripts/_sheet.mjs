import { chromium } from '@playwright/test'; import fs from 'node:fs'; import path from 'node:path';
const [dir,out,w,bg,...names]=process.argv.slice(2);
const b=await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] }); const p=await b.newPage({viewport:{width:1500,height:900}});
await p.setContent(`<body style="margin:0;background:${bg};display:flex;flex-wrap:wrap;gap:6px">`+names.map(n=>`<figure style="margin:0;color:#fff;font:12px sans-serif"><img width=${w} src="data:image/webp;base64,${fs.readFileSync(path.join(dir,n+'.webp')).toString('base64')}"><figcaption>${n}</figcaption></figure>`).join(''));
await p.waitForTimeout(300); await p.screenshot({path:out,fullPage:true}); await b.close();
