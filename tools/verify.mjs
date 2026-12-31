import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { fixedHTML } from './history.mjs';
import { offlineHTML } from './offline.mjs';
import { isAllowedPreviewFile } from './preview.mjs';
import { validateDirectoryNames } from './directory-names.mjs';

const { messages, detectLanguage } = createRequire(import.meta.url)('../locales.js');
const read = file => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');

test('manual update instructions require a visible update control', () => {
  const page = read('index.html');
  assert.match(page, /id="update"[^>]*hidden[^>]*>[^<]*<\/button>\s*<p data-text="browserUpdates"/);
  assert.match(read('style.css'), /#update\[hidden\]\s*\{\s*display:\s*none/);
  assert.match(page, /id="offline"[\s\S]*?<\/a>\s*<p data-text="downloadHelp"/);
  assert.doesNotMatch(read('offline.html'), /data-text="(?:updates|browserUpdates|downloadHelp)"/);
});

test('18 languages, complete labels and primary language fallback', () => {
  assert.equal(Object.keys(messages).length, 18);
  for (const [lang, t] of Object.entries(messages)) {
    assert.equal(detectLanguage([lang]), lang);
    for (const field of Object.keys(messages.en)) assert.ok(t[field]?.trim(), lang + ' ' + field);
    for (const [, field] of read('index.html').matchAll(/data-text="([^"]+)"/g)) assert.ok(t[field], lang + ' ' + field);
  }
  assert.equal(detectLanguage(['pl-PL', 'pt-BR']), 'en');
  assert.equal(detectLanguage(['zh-Hant-CN']), 'zh-TW');
  assert.equal(detectLanguage(['zh-Hans-HK']), 'zh-CN');
  assert.equal(detectLanguage([], 'fr-CA'), 'fr');
});

test('one portable file with same version, full license, and only R042 external link', () => {
  const html = read('offline.html');
  assert.equal(html, offlineHTML(), 'Rebuild with node tools/offline.mjs');
  assert.ok(html.includes(read('LICENSE').trimEnd()));
  assert.match(read('version.js').trim(), /^const RELEASE = 'v(?:\d{3}|[1-9]\d{3,})';$/);
  assert.ok(html.includes(read('version.js').trim()));
  const withoutR042 = html.replace('href="https://peterkuo.github.io/webApps/"', '').replace(/href="https:\/\/peterkuo\.github\.io\/webApps\/feedback\/[^"]*"/g, '');
  assert.doesNotMatch(withoutR042, /(?:href|src)\s*=|goatcounter|google-site-verification/i);
  assert.doesNotMatch(read('style.css'), /@import\b|url\(/i);
  assert.match(read('index.html'), /href="\.\/offline\.html" download=/);
});

test('keyboard shortcuts trigger the download link', () => {
  let keydown, calls = 0;
  runInNewContext(read('download.js'), {
    document: {
      addEventListener(type, fn) { if (type === 'keydown') keydown = fn; },
      getElementById(id) { assert.equal(id, 'offline'); return { click() { calls++; } }; }
    }
  });
  for (const [ctrlKey, metaKey] of [[false, true], [true, false], [false, false]]) {
    keydown({ ctrlKey, metaKey, key: 's', cancelable: true, preventDefault() {} });
  }
  assert.equal(calls, 2);
});

test('cache and home screen assets are local', () => {
  const files = new Set();
  const self = { registration: { scope: 'https://example.org/project/' }, addEventListener() {} };
  runInNewContext(read('sw.js') + '\nfor (const f of files) seen.add(f);',
    { self, seen: files, importScripts() {}, RELEASE: 'test' });
  for (const f of files) assert.ok(f.startsWith('./') && existsSync(f), f);
  for (const [, url] of read('index.html').matchAll(/(?:href|src)="(\.\/[^"]+)"/g)) assert.ok(files.has(url), url);
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.scope, './');
  assert.equal(manifest.start_url, './');
  for (const icon of manifest.icons) assert.ok(files.has(icon.src), icon.src);
});

test('Help distinguishes browser and installed updates from fixed offline files', () => {
  const page = read('index.html');
  const file = read('offline.html');
  assert.match(page, /id="update".*data-text="checkUpdate"/);
  assert.match(page, /id="update"[\s\S]*?data-text="browserUpdates"[\s\S]*?id="offline"[\s\S]*?data-text="downloadHelp"/);
  assert.match(file, /data-text="fixedVersion"/);
  assert.doesNotMatch(file, /data-text="updates"|serviceWorker|location\.reload|id="offline"|id="update"|\bfetch\(/);
  for (const t of Object.values(messages)) {
    for (const key of ['checking', 'latest', 'updated', 'updateFailed', 'checkUpdate']) assert.ok(t[key]?.trim());
    assert.ok(t.updates.includes(t.checkUpdate) && t.downloadHelp.includes('HTML'));
    assert.ok(t.updates && t.browserUpdates && t.updates !== t.browserUpdates && t.fixedVersion.includes('HTML'));
  }
  assert.equal(messages['zh-TW'].checkUpdate, '檢查更新並安裝');
  assert.match(page, /<dialog\b(?:(?!<\/dialog>)[\s\S])*id="update"/);
  assert.match(messages['zh-TW'].fixedVersion, /即使連網也不會自動更新/);
});

test('a download keeps the blank HTML for the displayed release', async () => {
  const file = read('offline.html');
  for (const match of [true, false]) {
    const link = { href: './offline.html' };
    const urls = [];
    runInNewContext(read('version.js') + '\n' + read('download.js'), {
      document: { getElementById: () => link, addEventListener() {} },
      installedMode: true,
      window: { caches: {} },
      navigator: { serviceWorker: { ready: Promise.resolve({ scope: 'https://example.org/app/' }) } },
      caches: {
        match: async (url, options) => {
          assert.equal(options.cacheName, 'webapp:https://example.org/app/:manual');
          return new Response(match ? file : file.replace(read('version.js').trim(), "const RELEASE = 'other';"));
        }
      },
      URL: { createObjectURL(blob) { urls.push(blob); return 'blob:snapshot'; } }
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(link.href, match ? 'blob:snapshot' : './offline.html');
    if (match) assert.equal(await urls[0].text(), file);
  }
});

test('only a click checks for updates and work in progress prevents a reload', async () => {
  for (const busy of [false, true]) {
    let checks = 0, reloads = 0;
    const hint = { dataset: { text: 'browserUpdates' } };
    const elements = {
      update: {}, updateStatus: { dataset: {} }, language: { addEventListener() {} }
    };
    const document = {
      documentElement: { lang: 'en' }, visibilityState: 'visible',
      getElementById: id => elements[id],
      querySelector: q => q === '[data-text="browserUpdates"]' ? hint : q === 'dialog' ? { open: true } : null
    };
    const active = {
      postMessage(message, [port]) {
        assert.equal(message, 'check-and-update');
        checks++;
        port.postMessage(10);
      }
    };
    const navigator = {
      standalone: true,
      serviceWorker: { controller: active, register: async () => ({}), ready: Promise.resolve({ active }) }
    };
    runInNewContext(read('site.js'), {
      document, navigator, messages, RELEASE: 'v009', isMatchClean: () => !busy,
      matchLanguage: () => null, URLSearchParams, MessageChannel, setTimeout, clearTimeout,
      location: { protocol: 'https:', search: '', reload: () => reloads++ }
    });
    assert.equal(hint.dataset.text, 'updates');
    assert.equal(hint.textContent, messages.en.updates);
    assert.equal(checks, 0);
    await elements.update.onclick();
    assert.equal(checks, 1);
    assert.equal(reloads, busy ? 0 : 1);
    assert.equal(elements.updateStatus.textContent, messages.en.updated);
  }
});

test('reserve extra space below the top inset and R042 text badge', () => {
  const html = read('index.html');
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /by TaiOne/);
  assert.match(html, /https:\/\/peterkuo\.github\.io\/webApps\//);
  const css = read('style.css');
  assert.match(css, /calc\(env\(safe-area-inset-top,\s*0px\) \+ var\(--top-gap\)\)/);
  assert.match(css, /--top-gap:\s*[1-9]\d*px/);
});

test('localized public directory names are complete', () => {
  const names = JSON.parse(read('tools/directory-names.json'));
  assert.deepEqual(Object.keys(names).sort(), Object.keys(messages).sort());
  validateDirectoryNames(names, 'flip-score');
});

test('one public GoatCounter visit, isolated from private URLs and offline use', () => {
  const entry = 'https://peterkuo.github.io/flip-score/';
  const code = read('site.js').split('// Count public page visits only.')[1].split('// End page count.')[0];
  function simulate(url, online = true, frame = false) {
    const hits = [], handlers = new Set();
    const document = {
      visibilityState: 'hidden', title: 'private',
      addEventListener: (_, fn) => handlers.add(fn),
      removeEventListener: (_, fn) => handlers.delete(fn)
    };
    const self = {};
    runInNewContext(code.slice(code.indexOf('\n')), {
      location: new URL(url), navigator: { onLine: online }, window: { self, top: frame ? {} : self },
      document, fetch: (u, options) => { hits.push([new URL(u), options]); return Promise.reject(Error('blocked')); }
    });
    assert.equal(hits.length, 0);
    document.visibilityState = 'visible';
    for (let i = 0; i < 2; i++) for (const fn of handlers) fn();
    return hits;
  }
  for (const suffix of ['?lang=ja&room=private#private', 'index.html']) {
    const hits = simulate(entry + suffix);
    assert.equal(hits.length, 1);
    const [[u, options]] = hits;
    assert.equal(u.origin + u.pathname, 'https://taione.goatcounter.com/count');
    assert.deepEqual([...u.searchParams.keys()], ['p', 't', 'rnd']);
    assert.equal(u.searchParams.get('p'), '/flip-score/');
    assert.equal(u.searchParams.get('t'), 'flip-score');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'origin');
  }
  for (const addr of ['file:///flip-score/index.html', 'http://localhost/flip-score/',
    'https://example.org/flip-score/', entry + 'other.html', entry + 'offline.html']) {
    assert.equal(simulate(addr).length, 0);
  }
  assert.equal(simulate(entry, false).length, 0);
  assert.equal(simulate(entry, true, true).length, 0);
});

test('archive index is valid and preview allows every local asset', () => {
  const rows = JSON.parse(read('history/index.json'));
  const blocked = JSON.parse(read('tools/blocked-versions.json'));
  assert.ok(Array.isArray(rows) && Array.isArray(blocked));
  const files = new Set();
  const self = { registration: { scope: 'https://example.org/project/' }, addEventListener() {} };
  runInNewContext(read('sw.js') + '\nfor (const f of files) seen.add(f);',
    { self, seen: files, importScripts() {}, RELEASE: 'test' });
  for (const [, url] of read('index.html').matchAll(/(?:href|src)="(\.\/[^"]+)"/g)) files.add(url);
  for (const f of files) {
    if (f === './') continue;
    const rel = f.replace(/^\.\//, '');
    assert.ok(isAllowedPreviewFile(rel), 'preview.mjs must allow ' + rel);
  }
});

test('archive builder refuses networked, unlicensed or unsupported storage copies', () => {
  const html = read('offline.html'), license = read('LICENSE');
  const version = html.match(/const RELEASE = '(v\d+)';/)[1];
  assert.match(fixedHTML(html, version, license), /Content-Security-Policy/);
  assert.throws(() => fixedHTML(html + 'fetch(url)', version, license));
  assert.throws(() => fixedHTML(html, version, ''));
  assert.throws(() => fixedHTML(html + 'localStorage.clear()', version, license));
});

test('interactive controls with ids in index.html are wired in scripts', () => {
  const html = read('index.html');
  const scripts = readdirSync('.').filter(f => f.endsWith('.js') && f !== 'sw.js').map(read).join('\n');
  const dialogFormCloseIds = new Set(
    [...html.matchAll(/<form[^>]*method="dialog"[^>]*>[\s\S]*?<\/form>/gi)]
      .flatMap(m => [...m[0].matchAll(/<button\b[^>]*\bid="([^"]+)"/gi)].map(b => b[1]))
  );
  for (const [, tag, id] of html.matchAll(/<(button|select|input)\b[^>]*\bid="([^"]+)"/gi)) {
    if (dialogFormCloseIds.has(id)) continue;
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wired = new RegExp(`(['"\`#])${escaped}\\b`).test(scripts);
    assert.ok(wired, `Orphan <${tag} id="${id}"> in index.html is never referenced by any script`);
  }
});

test('no silent keep-alive audio in sound.js', () => {
  const sound = read('sound.js');
  assert.doesNotMatch(sound, /setInterval|loop\s*=\s*true|Oscillator.*start\(\s*\)\s*;(?!.*stop)/i);
  assert.match(sound, /close\s*\(\)/);
  assert.match(sound, /suspend\s*\(\)/);
});

test('corrupt localStorage gracefully recovers default state in app.js', () => {
  const code = read('app.js').split('installErrorHandlers();')[0];
  const sandbox = {
    __res: null,
    STORAGE_KEY: 'flip-score:state:v1',
    localStorage: { getItem: () => '{bad json', setItem() {}, removeItem() {} },
    navigator: { languages: ['en'], language: 'en' },
    location: { search: '', hash: '', pathname: '/', origin: 'https://example.org', protocol: 'https:' },
    history: { state: null, replaceState() {} },
    document: { getElementById: () => null, documentElement: { lang: 'en', dir: 'ltr', dataset: {} } },
    messages, matchLanguage: () => null, detectLanguage,
    RELEASE: 'v001',
    URLSearchParams, console, setTimeout, clearTimeout
  };
  runInNewContext(code + '\n__res = { state, isMatchClean: isMatchClean() };', sandbox);
  assert.equal(sandbox.__res.state.sport, 'badminton');
  assert.equal(sandbox.__res.state.sides[0].score, 0);
  assert.equal(sandbox.__res.isMatchClean, true);
});

test('sport rules: badminton deuce/cap, table tennis serve rotation, swap & undo', () => {
  const code = read('app.js').split('installErrorHandlers();')[0];
  const noop = () => {};
  const sandbox = {
    __api: null,
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    navigator: { languages: ['en'], language: 'en' },
    location: { search: '', hash: '', pathname: '/', origin: 'https://example.org', protocol: 'https:' },
    history: { state: null, replaceState: noop },
    document: { getElementById: () => null, querySelector: () => null, documentElement: { lang: 'en', dir: 'ltr', dataset: {} }, hidden: false, activeElement: null },
    messages, matchLanguage: () => null, detectLanguage,
    RELEASE: 'v001',
    URLSearchParams, console, setTimeout: () => 0, clearTimeout: noop
  };
  runInNewContext(code + `
    __api = {
      getState: () => state,
      addScore, swapSides, undoLast, nextSet, evaluateSetStatus,
      setSport: (sp) => { state.sport = sp; state.target = SPORTS[sp].target; state.bestOf = SPORTS[sp].bestOf; state.autoServe = SPORTS[sp].autoServe; state.sides[0].score = 0; state.sides[1].score = 0; state.sides[0].sets = 0; state.sides[1].sets = 0; state.serve = 0; state.lastServeStart = 0; }
    };
  `, sandbox);
  const api = sandbox.__api;
  // Badminton: 20-20 is deuce, 29-29 -> 30-29 wins at cap
  api.getState().sides[0].score = 20;
  api.getState().sides[1].score = 20;
  assert.equal(api.evaluateSetStatus().kind, 'none');
  api.addScore(1, 1); // 20-21 -> serve goes to side 1, side 1 has set point
  assert.equal(api.getState().serve, 1);
  assert.equal(api.evaluateSetStatus().kind, 'setPoint');
  api.getState().sides[0].score = 29;
  api.getState().sides[1].score = 29;
  api.addScore(0, 1); // 30-29 cap win
  assert.equal(api.evaluateSetStatus().kind, 'setWin');
  assert.equal(api.evaluateSetStatus().side, 0);
  // Swap sides swaps scores, colors, serve
  const c0 = api.getState().sides[0].colorSlot;
  api.swapSides();
  assert.equal(api.getState().sides[0].score, 29);
  assert.equal(api.getState().sides[1].score, 30);
  assert.notEqual(api.getState().sides[0].colorSlot, c0);
  // Undo restores previous court layout
  api.undoLast();
  assert.equal(api.getState().sides[0].score, 30);
  assert.equal(api.getState().sides[1].score, 29);
  // Table Tennis: serve switches every 2 points, then every 1 at 10-10
  api.setSport('tabletennis');
  assert.equal(api.getState().serve, 0);
  api.addScore(0, 1); // total 1 -> still 0
  assert.equal(api.getState().serve, 0);
  api.addScore(1, 1); // total 2 -> switch to 1
  assert.equal(api.getState().serve, 1);
  api.getState().sides[0].score = 10;
  api.getState().sides[1].score = 10;
  api.addScore(0, 1); // total 21 -> odd -> serve 1
  assert.equal(api.getState().serve, 1);
  api.addScore(1, 1); // total 22 -> even -> serve 0
  assert.equal(api.getState().serve, 0);
});

test('review fixes: custom target rules, set-end lock, manual TT serve, setHistory & swapNextSet', () => {
  const code = read('app.js').split('installErrorHandlers();')[0];
  const noop = () => {};
  const sandbox = {
    __api: null,
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    navigator: { languages: ['en'], language: 'en' },
    location: { search: '', hash: '', pathname: '/', origin: 'https://example.org', protocol: 'https:' },
    history: { state: null, replaceState: noop },
    document: { getElementById: () => null, querySelector: () => null, documentElement: { lang: 'en', dir: 'ltr', dataset: {} }, hidden: false, activeElement: null },
    messages, matchLanguage: () => null, detectLanguage,
    RELEASE: 'v002',
    URLSearchParams, console, setTimeout: () => 0, clearTimeout: noop
  };
  runInNewContext(code + `
    __api = {
      getState: () => state,
      addScore, toggleServe, swapSides, undoLast, nextSet, evaluateSetStatus, buildShareText
    };
  `, sandbox);
  const api = sandbox.__api;
  const st = api.getState();

  // 1. Basketball with custom target (e.g., 3x3 to 21) triggers setPoint and setWin
  st.sport = 'basketball';
  st.target = 21;
  st.bestOf = 1;
  st.sides[0].score = 20;
  st.sides[1].score = 18;
  assert.equal(api.evaluateSetStatus().kind, 'matchPoint');
  api.addScore(0, 1);
  assert.equal(api.evaluateSetStatus().kind, 'setWin');
  // 2. Set-end lock prevents accidental +1 on losing side, while -1 still works
  api.addScore(1, 1);
  assert.equal(st.sides[1].score, 18);
  api.addScore(0, -1);
  assert.equal(st.sides[0].score, 20);

  // 3. Badminton with custom target 35 is not killed at 31-30 by cap: 30
  st.sport = 'badminton';
  st.target = 35;
  st.bestOf = 3;
  st.sides[0].score = 31;
  st.sides[1].score = 30;
  st.sides[0].sets = 0;
  st.sides[1].sets = 0;
  assert.equal(api.evaluateSetStatus().kind, 'none');

  // 4. Table tennis manual serve override persists on next point
  st.sport = 'tabletennis';
  st.target = 11;
  st.autoServe = true;
  st.sides[0].score = 2;
  st.sides[1].score = 0;
  st.serve = 1;
  st.lastServeStart = 0;
  api.toggleServe(0); // manually correct server to 0 at total=2
  assert.equal(st.serve, 0);
  api.addScore(0, 1); // total=3 (same 2-point block) -> stays 0
  assert.equal(st.serve, 0);
  api.addScore(1, 1); // total=4 (next block) -> switches to 1
  assert.equal(st.serve, 1);

  // 5. Swap & Next Set records setHistory, swaps sides & history, and 1-step Undo restores all
  st.sport = 'badminton';
  st.target = 21;
  st.bestOf = 3;
  st.sides[0].score = 21;
  st.sides[1].score = 19;
  st.sides[0].sets = 0;
  st.sides[1].sets = 0;
  st.setHistory = [];
  api.nextSet(true);
  assert.equal(st.sides[0].score, 0);
  assert.equal(st.sides[1].score, 0);
  assert.equal(st.sides[0].sets, 0);
  assert.equal(st.sides[1].sets, 1);
  assert.equal(JSON.stringify(st.setHistory), JSON.stringify([[19, 21]]));
  assert.match(api.buildShareText(), /\(19-21\)/);
  api.undoLast();
  assert.equal(st.sides[0].score, 21);
  assert.equal(st.sides[1].score, 19);
  assert.equal(st.sides[0].sets, 0);
  assert.equal(JSON.stringify(st.setHistory), '[]');
});
