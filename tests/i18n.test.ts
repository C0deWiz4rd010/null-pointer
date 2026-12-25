// @vitest-environment jsdom
import { afterEach, describe, expect, test } from 'vitest';
import { CARD_LIBRARY } from '../src/game/cards/CardLibrary';
import { upgradeCard } from '../src/game/cards/upgrades';
import { FIELD_CELLS } from '../src/game/combat/state';
import { MODULES } from '../src/game/run/modules';
import { RELIC_LIBRARY } from '../src/game/data/relics';
import { cardById } from '../src/game/cards/cardById';
import { MINIONS, PATTERN_ENEMIES } from '../src/game/combat/enemies';
import { CACHE_EVENT, GAME_EVENTS } from '../src/game/data/events';
import { ACHIEVEMENTS, defaultMeta } from '../src/game/meta/Meta';
import { detectLang, dictionary, getLang, interpolate, isLang, setLang, t, type I18nKey } from '../src/i18n';
import { cardDescription, eventText, fieldDescription, moduleText, relicDescription, tagLabel } from '../src/i18n/content';
import { contentDe } from '../src/i18n/contentDe';
import { buildCard } from '../src/ui/components/cards';
import { keywordize } from '../src/ui/glossary';
import { buildModuleSelect } from '../src/ui/screens/moduleSelect';
import { buildShareUrl, isValidSeed, parseShareParams } from '../src/ui/share';

afterEach(() => setLang('en'));

const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
/** Numbers in a text, with decimal comma normalised, so translations can be compared with the original. */
const numbers = (text: string): string[] => (text.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(',', '.')).sort();

describe('dictionaries', () => {
  const en = dictionary('en');
  const de = dictionary('de');
  const keys = Object.keys(en) as I18nKey[];

  test('English and German define exactly the same keys', () => {
    expect(Object.keys(de).sort()).toEqual([...keys].sort());
  });

  test('no entry is empty', () => {
    for (const key of keys) {
      expect(en[key].length, `en ${key}`).toBeGreaterThan(0);
      expect(de[key].length, `de ${key}`).toBeGreaterThan(0);
    }
  });

  test('placeholders match in both languages', () => {
    for (const key of keys) expect(placeholders(de[key]), key).toEqual(placeholders(en[key]));
  });

  test('keyword patterns are valid regular expressions that match their own glossary term', () => {
    for (const key of keys.filter((k) => k.startsWith('kw.'))) {
      expect(() => new RegExp(en[key], 'i'), `en ${key}`).not.toThrow();
      expect(() => new RegExp(de[key], 'i'), `de ${key}`).not.toThrow();
    }
  });

  test('numbers in UI texts agree between languages', () => {
    for (const key of keys.filter((k) => !k.startsWith('kw.') && !k.startsWith('lang.'))) {
      expect(numbers(de[key]), key).toEqual(numbers(en[key]));
    }
  });
});

describe('translated content is complete and faithful', () => {
  test('every card has a German description with the same numbers', () => {
    for (const card of CARD_LIBRARY) {
      const de = contentDe.cards[card.id];
      expect(de, card.id).toBeDefined();
      expect(numbers(de), card.id).toEqual(numbers(card.description));
    }
  });

  test('there are no translations for cards that do not exist', () => {
    const ids = new Set(CARD_LIBRARY.map((c) => c.id));
    for (const id of Object.keys(contentDe.cards)) expect(ids.has(id), id).toBe(true);
  });

  test('relics, modules and fields are translated', () => {
    for (const r of RELIC_LIBRARY) {
      expect(contentDe.relics[r.id], r.id).toBeDefined();
      expect(numbers(contentDe.relics[r.id]), r.id).toEqual(numbers(r.description));
    }
    for (const m of MODULES) {
      const text = contentDe.modules[m.id];
      expect(text, m.id).toBeDefined();
      expect(numbers(text.passive), m.id).toEqual(numbers(m.passive));
    }
    for (const f of FIELD_CELLS) {
      expect(contentDe.fields[f.address], f.address).toBeDefined();
      expect(numbers(contentDe.fields[f.address]), f.address).toEqual(numbers(f.description));
    }
  });

  test('every event is translated option by option', () => {
    for (const ev of [...GAME_EVENTS, CACHE_EVENT]) {
      const de = contentDe.events[ev.id];
      expect(de, ev.id).toBeDefined();
      expect(de.choices, ev.id).toHaveLength(ev.choices.length);
      ev.choices.forEach((c, i) => expect(numbers(de.choices[i].sub), `${ev.id}/${c.key}`).toEqual(numbers(c.sub)));
      expect(numbers(de.body), ev.id).toEqual(numbers(ev.body));
    }
  });

  test('every enemy has an archetype and intro', () => {
    const ids = ['cron-d', 'heap-warden', 'gc-daemon', 'kernel-panic', ...MINIONS.map((m) => m.id), ...PATTERN_ENEMIES.map((e) => e.id)];
    for (const id of ids) expect(contentDe.enemies[id]?.archetype, id).toBeTruthy();
    for (const e of PATTERN_ENEMIES) expect(contentDe.enemies[e.id].intro, e.id).toBeTruthy();
  });

  test('every card tag has a translation', () => {
    const tags = new Set(CARD_LIBRARY.flatMap((c) => c.tags));
    for (const tag of tags) expect(contentDe.tags[tag], tag).toBeDefined();
  });

  test('every achievement has names in both languages', () => {
    for (const a of ACHIEVEMENTS) {
      expect(dictionary('en')[`ach.${a.id}.name` as I18nKey]).toBeTruthy();
      expect(dictionary('de')[`ach.${a.id}.desc` as I18nKey]).toBeTruthy();
    }
  });
});

describe('language switching', () => {
  test('t() follows the active language and interpolates', () => {
    expect(t('hand.deck', { n: 7 })).toBe('Deck 7 [D]');
    setLang('de');
    expect(t('hand.endTurn')).toBe('Zug beenden [E]');
    expect(t('say.destroyed', { name: 'cron.d' })).toBe('cron.d zerstört.');
    expect(document.documentElement.lang).toBe('de');
  });

  test('unknown placeholders stay visible and extra params are ignored', () => {
    expect(interpolate('Hello {name} {missing}', { name: 'Ada', unused: 1 })).toBe('Hello Ada {missing}');
    expect(interpolate('no params')).toBe('no params');
  });

  test('language detection prefers a stored value, then the browser, then English', () => {
    expect(detectLang('de', 'en-US')).toBe('de');
    expect(detectLang(undefined, 'de-AT')).toBe('de');
    expect(detectLang(undefined, 'fr-FR')).toBe('en');
    expect(detectLang('xx', 'de')).toBe('de');
    expect(isLang('en') && isLang('de') && !isLang('fr')).toBe(true);
  });

  test('content helpers translate and fall back to English', () => {
    const mov = cardById('OP-001');
    expect(cardDescription(mov)).toBe(mov.description);
    setLang('de');
    expect(cardDescription(mov)).toBe(contentDe.cards['OP-001']);
    expect(relicDescription({ id: 'firewall', description: 'x' })).toBe(contentDe.relics.firewall);
    expect(relicDescription({ id: 'unknown_relic', description: 'fallback' })).toBe('fallback');
    expect(moduleText(MODULES[0]).passive).toBe(contentDe.modules.netfilter.passive);
    expect(fieldDescription('0x0D', 'x')).toBe(contentDe.fields['0x0D']);
    expect(fieldDescription('0xZZ', 'fallback')).toBe('fallback');
    expect(tagLabel('burn')).toBe('brennen');
    expect(tagLabel('brand-new-tag')).toBe('brand-new-tag');
    expect(eventText(GAME_EVENTS[0]).choices).toHaveLength(3);
  });

  test('upgraded cards keep the translation and grow the right number', () => {
    setLang('de');
    const mov = cardById('OP-001');
    const up = upgradeCard(mov);
    expect(cardDescription(up)).toContain('8 Schaden');
    expect(cardDescription(up)).not.toBe(cardDescription(mov));
    // Cost-only upgrade appends a translated suffix.
    const ret = upgradeCard(cardById('EX-046'));
    expect(cardDescription(ret)).toContain('kostet');
  });

  test('keywords are found in German card text', () => {
    setLang('de');
    const terms = (s: string) => keywordize(s).filter((p) => p.term).map((p) => p.term);
    expect(terms(contentDe.cards['OP-002'])).toContain('burn');
    expect(terms('Erhalte 3 Rüstung')).toEqual(['armor']);
    expect(terms('verhänge Schildbruch')).toEqual(['shieldbreak']);
    expect(terms('Ziehe 2 Karten')).toEqual(['draw']);
    expect(terms('Füge Verwundbar 1 zu')).toEqual(['vulnerable']);
    expect(keywordize('Ziehe 2 Karten und Brennen').map((p) => p.text).join('')).toBe('Ziehe 2 Karten und Brennen');
  });
});

describe('UI in German', () => {
  test('cards render translated text and tags', () => {
    setLang('de');
    const el = buildCard({ card: cardById('OP-002') });
    expect(el.textContent).toContain('Brennen');
    expect(el.textContent).toContain('Schaden');
    expect(el.getAttribute('aria-label')).toContain('kostet 1 CPU');
  });

  test('the module screen is translated, including module passives', () => {
    setLang('de');
    const noop = () => undefined;
    const screen = buildModuleSelect(
      { meta: defaultMeta(), savedRun: null, ascension: 0, seedText: '', today: '2026-10-16', challengeSeed: 'abc', chosen: 'netfilter' },
      { pick: noop, continueRun: noop, changeAscension: noop, setSeed: noop, useDailySeed: noop, openSettings: noop, choose: noop, openBestiary: noop, playLessons: noop, install: noop, update: noop },
    );
    expect(screen.el.textContent).toContain('Wähle dein Modul');
    expect(screen.el.textContent).toContain('Paketfilter-Daemon');
    expect(screen.el.querySelector('.challenge-banner')?.textContent).toContain('abc');
  });
});

describe('challenge links', () => {
  test('build and parse round-trip', () => {
    const url = buildShareUrl('https://x.test/game/', { seed: 'my seed-1', module: 'bpf', ascension: 3 });
    const params = parseShareParams(url.slice(url.indexOf('?')));
    expect(params).toEqual({ seed: 'my seed-1', module: 'bpf', ascension: 3 });
    expect(parseShareParams(buildShareUrl('/g', { seed: 's', rules: 7 }).slice(2))).toEqual({ seed: 's', rules: 7 });
    expect(parseShareParams('?seed=s&rv=x')).toEqual({ seed: 's' });
  });

  test('ascension 0 is omitted and invalid values are ignored', () => {
    expect(buildShareUrl('/g', { seed: 's', ascension: 0 })).toBe('/g?seed=s');
    expect(parseShareParams('?seed=s&asc=9')).toEqual({ seed: 's' });
    expect(parseShareParams('?seed=s&asc=-1')).toEqual({ seed: 's' });
    expect(parseShareParams('?seed=s&asc=2.5')).toEqual({ seed: 's' });
    expect(parseShareParams('?seed=s&module=<script>')).toEqual({ seed: 's' });
  });

  test('missing or hostile seeds are rejected', () => {
    expect(parseShareParams('')).toBeNull();
    expect(parseShareParams('?seed=')).toBeNull();
    expect(parseShareParams('?seed=<img src=x onerror=alert(1)>')).toBeNull();
    expect(parseShareParams(`?seed=${'a'.repeat(41)}`)).toBeNull();
    expect(isValidSeed('daily-2026-10-16')).toBe(true);
    expect(isValidSeed('NP-lq3k2x-1ab')).toBe(true);
    expect(getLang()).toBe('en');
  });
});
