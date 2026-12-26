// film strips of card effects: node scripts/_fx.mjs <outdir> [desktop|phone] [fx] <ids...>
import { chromium } from '@playwright/test'; import { createServer } from 'vite'; import { mkdirSync, writeFileSync } from 'node:fs';
const [out, dev, fx, ...ids] = process.argv.slice(2); mkdirSync(out, { recursive: true });
const port = 5330 + Math.floor(Math.random() * 60);
const server = await createServer({ resolve: { preserveSymlinks: true }, server: { port, fs: { strict: false }, watch: null, hmr: false }, logLevel: 'error' }); await server.listen();
const b = await chromium.launch({ channel: 'chrome', args: ['--disable-gpu'] });
const p = await (await b.newContext(dev === 'phone' ? { viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 800 } })).newPage();
p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('console', (m) => { if (m.type() === 'error') console.log('CON', m.text()); });
await p.goto(server.resolvedUrls.local[0]); await p.waitForFunction(() => window.__np);
await p.evaluate(() => { const np = window.__np; np.updateMeta((m) => ({ ...m, unlockedModules: ['netfilter', 'ext4', 'nvidia', 'wireguard', 'bpf'], settings: { ...m.settings, tutorialDone: true } })); np.setSpeed(1); np.render(); });
await p.waitForTimeout(300); await p.keyboard.press('1'); await p.waitForTimeout(2500);
for (let at = 0; at < ids.length; at += 5) {
  const part = ids.slice(at, at + 5);
  const data = await p.evaluate(async ([part, fx]) => {
    const { buildTimeline } = await import(new URL('src/ui/timeline.ts', location.href).pathname); const { cardById } = await import(new URL('src/game/cards/cardById.ts', location.href).pathname);
    const np = window.__np; const c = np.combat; const R = np.renderer; const app = R.app; R.setFxLevel(fx);
    const times = [60, 130, 190, 250, 320, 400, 520, 700];
    const W = 300, H = 300; const sheet = Object.assign(document.createElement('canvas'), { width: W * times.length, height: H * part.length }); const ctx = sheet.getContext('2d');
    app.ticker.stop(); let clock = performance.now() + 1e5; const tick = () => { clock += 1000 / 60; app.ticker.update(clock); }; app.ticker.update(clock);
    for (const [row, spec] of part.entries()) {
      const [id, dist = '2'] = spec.replace('!', '').split('@'); const enemyTurn = id === 'ENEMY';
      c.startCombatNode({ type: 'fight', enemyId: 'x', encounterId: 'process-tree', boardId: 'page-zero' }, 0);
      const s = c.capture(); const card = enemyTurn ? null : cardById(id);
      s.combat.player.position = { q: -1, r: 1 }; const d = +dist; s.combat.enemies[0].position = { q: -1 + d, r: 1 - (d > 1 ? 1 : 0) }; if (s.combat.enemies[1]) s.combat.enemies[1].position = { q: 1, r: -1 };
      s.combat.player.cpu = 9; s.combat.player.stackCount = 4; s.combat.zones = []; s.combat.walls = []; if (id === 'NF-4') s.combat.drops = [{ q: 0, r: 0 }, { q: 0, r: 1 }];
      for (const e of s.combat.enemies) { e.cpu = 5; if (spec.endsWith('!')) e.hp = 3; else e.hp = e.maxHp = 60; }
      if (card) s.combat.hand[0] = { ...card, uid: 'fx' };
      c.load(s); np.shown = null; np.render(); for (let i = 0; i < 60; i += 1) tick();
      c.takeEvents(); const shown = c.fork(); const e0 = c.snapshot().enemies[0].position;
      const hex = !card || card.target === 'none' ? undefined : card.target === 'self' ? { q: -1, r: 0 } : card.target === 'hex' ? { q: 0, r: 0 } : e0;
      R.aimCard(hex ?? null); 
      const ok = enemyTurn ? c.endTurn() : c.playCard('fx', hex); const events = c.takeEvents(); if (!events.length) console.error('nothing: ' + spec + ' ' + JSON.stringify(ok));
      R.beginEvents(events, 1); let due = 0; const beats = buildTimeline(events, enemyTurn ? 1800 : 900, 1).map((x) => { const r = { at: due, events: x.events }; due += x.ms; return r; });
      let col = 0; const start = enemyTurn ? 150 : 0;
      for (let ms = 0; col < times.length; ms += 1000 / 60) {
        while (beats.length && beats[0].at <= ms) { const { events } = beats.shift(); shown.replay(events); for (const ev of events) R.showEvent(ev, c.snapshot().player.uid); const snap = shown.snapshot(); snap.stepTargets = []; R.render(snap, []); }
        tick();
        if (ms - start >= times[col]) {
          app.render(); const l = R.layout; const scale = app.view.width / app.view.clientWidth; const side = l.radius * 6.4;
          ctx.drawImage(app.view, (l.centerX - side / 2) * scale, (l.centerY - side * 0.56) * scale, side * scale, side * scale, col * W, row * H, W, H); col += 1;
        }
      }
      ctx.fillStyle = '#fff'; ctx.font = '16px sans-serif'; ctx.fillText((card?.name ?? 'enemy') + ' ' + spec, 6, row * H + 18);
    }
    app.ticker.start(); return sheet.toDataURL('image/png').split(',')[1];
  }, [part, fx]);
  writeFileSync(`${out}/${dev}-${fx}-${at / 5}.png`, Buffer.from(data, 'base64'));
}
await b.close(); await server.close(); process.exit(0);
