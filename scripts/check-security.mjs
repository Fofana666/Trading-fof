#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const alias = readFileSync(new URL('../SignauxLive.html', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/pages.yml', import.meta.url), 'utf8');
assert.equal(alias, index, 'SignauxLive.html must stay synchronized with the deployed index.html');
const actionRefs = [...workflow.matchAll(/^\s*uses:\s*([^\s#]+)/gm)].map(match => match[1]);
assert.equal(actionRefs.length, 4, 'Unexpected GitHub Actions workflow dependencies');
assert(actionRefs.every(ref => /^actions\/[a-z-]+@[0-9a-f]{40}$/.test(ref)), 'Every workflow action must be pinned to a full commit SHA');

const scripts = [...index.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
assert.equal(scripts.length, 2, 'Expected the bundled chart library and the app script');
assert(scripts.every(([, attrs]) => !/\bsrc\s*=/i.test(attrs)), 'Unexpected remote script source');

const cspTag = index.match(/<meta\b(?=[^>]*http-equiv=["']Content-Security-Policy["'])[^>]*>/i);
assert(cspTag, 'Missing the Content-Security-Policy meta tag');
const csp = cspTag[0].match(/\bcontent="([^"]*)"/i)?.[1];
assert(csp, 'Could not read CSP content');
assert(!csp.includes('CSP_VENDOR_HASH') && !csp.includes('CSP_APP_HASH'), 'CSP contains a placeholder hash');

const directives = new Map(csp.split(';').map(part => {
  const [name, ...values] = part.trim().split(/\s+/);
  return [name, values];
}));
assert.deepEqual(directives.get('default-src'), ["'none'"]);
assert.deepEqual(directives.get('base-uri'), ["'none'"]);
assert.deepEqual(directives.get('object-src'), ["'none'"]);
assert.deepEqual(directives.get('form-action'), ["'none'"]);
assert.deepEqual(directives.get('connect-src'), [
  'https://www.okx.com',
  'https://api.kraken.com',
  'https://query1.finance.yahoo.com',
  'https://api.telegram.org'
], 'Unexpected network destination in connect-src');
assert(directives.get('style-src')?.includes("'unsafe-inline'"), 'Inline styles are required by the current static UI');
assert(!directives.get('script-src')?.includes("'unsafe-inline'"), 'Inline scripts must remain hash-authorized, not broadly enabled');

for (const [indexInPage, [, , body]] of scripts.entries()) {
  const digest = createHash('sha256').update(body, 'utf8').digest('base64');
  assert(directives.get('script-src')?.includes(`'sha256-${digest}'`), `CSP hash mismatch for inline script ${indexInPage + 1}`);
  new vm.Script(body, { filename: `index.html:inline-script-${indexInPage + 1}` });
}

const app = scripts.at(-1)[2];
assert.match(index, /<meta\s+name="referrer"\s+content="no-referrer"\s*>/i);
assert.match(app, /AbortController/);
assert.match(app, /credentials:\s*'omit'/);
assert.match(app, /validateRiskParameters\(\$\('#balance'\)\.value,\s*\$\('#risk'\)\.value\)/);
assert.match(app, /validateRiskParameters\(\$\('#sBalance'\)\.value,\s*\$\('#sRisk'\)\.value\)/);
assert.doesNotMatch(app, /parseFloat\(\$\('#(?:sBalance|balance)'\)\.value\)\s*\|\|/);
assert.match(app, /const loadScanBars = createBarRequestCache\(fetchBars\)/);
assert.match(app, /const loadGraphBars = createBarRequestCache\(fetchBars\)/);
assert.match(app, /graphBuild\(mk, tf, loadGraphBars\)/);
assert.match(app, /analyseMarket\(t\.mk, t\.prof, balance, riskPct, null, loadScanBars\)/);
assert.match(app, /storageRemove\('signaux_live_tg'\)/);
assert.doesNotMatch(app, /(?:localStorage\.setItem|storageSet)\s*\(\s*['"]signaux_live_tg['"]/);
assert.doesNotMatch(app, /\beval\s*\(|\bnew\s+Function\s*\(|document\.write\s*\(|XMLHttpRequest|WebSocket/);

const markup = index.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '');
assert.doesNotMatch(markup, /\bon[a-z]+\s*=/i, 'Inline HTML event handler found');
assert.doesNotMatch(markup, /javascript\s*:/i, 'javascript: URL found');

// Exercise the network wrapper with stubbed fetch: no network traffic is made.
const wrapperStart = app.indexOf('const API_TIMEOUT_MS =');
const wrapperEnd = app.indexOf('const MARKETS =', wrapperStart);
assert(wrapperStart >= 0 && wrapperEnd > wrapperStart, 'Could not isolate fetchJSON');
const networkContext = vm.createContext({
  fetch: async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ ok: true }) }),
  setTimeout: globalThis.setTimeout,
  clearTimeout: globalThis.clearTimeout,
  AbortController
});
vm.runInContext(`${app.slice(wrapperStart, wrapperEnd)}\nglobalThis.fetchJSONUnderTest = fetchJSON;`, networkContext);
let sentOptions;
networkContext.fetch = async (_url, options) => {
  sentOptions = options;
  return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ ok: true }) };
};
assert.deepEqual(await networkContext.fetchJSONUnderTest('https://www.okx.com/test'), { ok: true });
assert.equal(sentOptions.credentials, 'omit');
assert.equal(sentOptions.cache, 'no-store');
assert.equal(sentOptions.referrerPolicy, 'no-referrer');
assert.equal(sentOptions.redirect, 'error');
networkContext.fetch = async () => ({ ok: false, status: 503, headers: { get: () => 'application/json' }, json: async () => ({}) });
await assert.rejects(networkContext.fetchJSONUnderTest('https://www.okx.com/test'), /HTTP 503/);
networkContext.fetch = async () => ({ ok: true, status: 200, headers: { get: () => 'text/html' }, json: async () => ({}) });
await assert.rejects(networkContext.fetchJSONUnderTest('https://www.okx.com/test'), /réponse non JSON/);
networkContext.fetch = (_url, options) => new Promise((_resolve, reject) => {
  options.signal.addEventListener('abort', () => {
    const error = new Error('aborted'); error.name = 'AbortError'; reject(error);
  }, { once: true });
});
networkContext.setTimeout = callback => { queueMicrotask(callback); return 0; };
networkContext.clearTimeout = () => {};
await assert.rejects(networkContext.fetchJSONUnderTest('https://www.okx.com/test'), /délai de réponse dépassé/);

// Exercise input validation against valid, malformed, pre-2000, seconds-based, and future OHLC rows.
const helperStart = app.indexOf('const isRecord =');
const helperEnd = app.indexOf('function storageGet', helperStart);
const validateStart = app.indexOf('function validateBars(');
const validateEnd = app.indexOf('async function fetchBars(', validateStart);
assert(helperStart >= 0 && helperEnd > helperStart && validateStart >= 0 && validateEnd > validateStart, 'Could not isolate bar validation');
const validationContext = vm.createContext({});
vm.runInContext(`${app.slice(helperStart, helperEnd)}\n${app.slice(validateStart, validateEnd)}\nglobalThis.validateBarsUnderTest = validateBars;\nglobalThis.validateRiskParametersUnderTest = validateRiskParameters;`, validationContext);
const riskSettings = validationContext.validateRiskParametersUnderTest('1000', '1');
assert.equal(riskSettings.balance, 1000);
assert.equal(riskSettings.riskPct, 1);
for(const [balance, risk, reason] of [
  ['', '1', /Capital invalide/], ['0', '1', /Capital invalide/], ['-1', '1', /Capital invalide/],
  ['1000xyz', '1', /Capital invalide/], ['Infinity', '1', /Capital invalide/],
  ['1000', '', /Risque invalide/], ['1000', '0', /Risque invalide/], ['1000', '-1', /Risque invalide/],
  ['1000', '1xyz', /Risque invalide/], ['1000', 'Infinity', /Risque invalide/],
  ['1e16', '1', /Capital invalide/], ['1e8', '1e10', /plage calculable/]
]) assert.throws(() => validationContext.validateRiskParametersUnderTest(balance, risk), reason);
const now = Date.now();
const validBar = { t: now - 60000, o: 10, h: 12, l: 9, c: 11 };
const accepted = validationContext.validateBarsUnderTest([
  validBar,
  { t: now - 30000, o: 10, h: 8, l: 9, c: 11 },
  { t: now + 25 * 3600000, o: 10, h: 12, l: 9, c: 11 },
  { t: Date.UTC(1999,11,31), o: 10, h: 12, l: 9, c: 11 },
  { t: now - 10000, o: 0, h: 12, l: 9, c: 11 },
  { t: now - 5000, o: 10, h: 1e13, l: 9, c: 11 }
]);
assert.equal(accepted.length, 1, 'Malformed market bars were not filtered');
assert.equal(accepted[0].c, 11);
assert.throws(() => validationContext.validateBarsUnderTest([{ t: 1700000000, o: 1, h: 2, l: 1, c: 2 }]), /Aucune bougie valide/);

// Exercise scan-scoped candle request memoization without calling any provider.
const loaderStart = app.indexOf('function createBarRequestCache(');
const loaderEnd = app.indexOf('\nfunction tfLabel(', loaderStart);
assert(loaderStart >= 0 && loaderEnd > loaderStart, 'Could not isolate scan bar loader');
const loaderContext = vm.createContext({});
vm.runInContext(`${app.slice(loaderStart, loaderEnd)}\nglobalThis.createBarRequestCacheUnderTest = createBarRequestCache;`, loaderContext);
const fetchCalls = [];
const sharedBars = [{ t: 1, o: 1, h: 2, l: 1, c: 2 }];
const loadScanBars = loaderContext.createBarRequestCacheUnderTest(async (market, tf) => {
  fetchCalls.push(`${market}:${tf}`);
  await Promise.resolve();
  return sharedBars;
});
const [firstBars, secondBars] = await Promise.all([
  loadScanBars('BTC-USDT', '15m'), loadScanBars('BTC-USDT', '15m')
]);
assert.strictEqual(firstBars, sharedBars);
assert.strictEqual(secondBars, sharedBars);
assert.strictEqual(await loadScanBars('BTC-USDT', '15m'), sharedBars, 'Resolved scan data should be reused');
assert.deepEqual(fetchCalls, ['BTC-USDT:15m'], 'Same market/timeframe should make exactly one provider request');
await loadScanBars('BTC-USDT', '1h');
assert.deepEqual(fetchCalls, ['BTC-USDT:15m', 'BTC-USDT:1h'], 'Different timeframes must not collide in the cache');
let failedFetchCalls = 0;
const loadFailingScanBars = loaderContext.createBarRequestCacheUnderTest(async () => {
  failedFetchCalls++;
  throw new Error('provider unavailable');
});
const failedRequest1 = loadFailingScanBars('BTC-USDT', '5m');
const failedRequest2 = loadFailingScanBars('BTC-USDT', '5m');
await Promise.all([
  assert.rejects(failedRequest1, /provider unavailable/),
  assert.rejects(failedRequest2, /provider unavailable/),
  assert.rejects(loadFailingScanBars('BTC-USDT', '5m'), /provider unavailable/)
]);
assert.equal(failedFetchCalls, 1, 'A failed timeframe should not be retried repeatedly during the same scan');

// Regression-test graphAlert's declaration order and awaited Telegram outcome with stubs.
const alertStart = app.indexOf('async function graphAlert(D, pat){');
const alertEnd = app.indexOf('/* affichage de l\'état d\'alerte sous le graphique */', alertStart);
assert(alertStart >= 0 && alertEnd > alertStart, 'Could not isolate graphAlert');
let savedAlert;
const alertContext = vm.createContext({
  graphAlertOf: () => ({ lv: { level: 'ENTREE', prio: 3, label: 'Signal de test' } }),
  loadAlerts: () => [],
  saveAlerts: alerts => { savedAlert = alerts.at(-1); return true; },
  gAlertState: () => Object.create(null),
  gAlertSave: () => {},
  tpForRR: () => 115,
  FMT: value => String(value),
  shortName: () => 'BTC',
  tfLabel: () => 'M15',
  kindOfTf: () => 'M15',
  boundedText: value => String(value ?? '').slice(0,240),
  toast: () => {}, beepOpportunity: () => {}, beep: () => {}, sysNotify: () => {}, renderAlerts: () => {},
  TG_RUNTIME: { token: '', chat: '', on: false },
  tgSend: async () => ({ ok: true })
});
vm.runInContext(`${app.slice(alertStart, alertEnd)}\nglobalThis.graphAlertUnderTest = graphAlert;`, alertContext);
const testSignal = { entry: 100, sl: 95, zone: [99,101], dir: 'buy', kind: 'trend', tp: 110, rr: 2, status: 'signal', zoneItems: [] };
const testGraph = { sig: testSignal, mkId: 'BTC-USDT', mk: { id: 'BTC-USDT' }, tf: '15m', dec: 2,
  price: 100, rrTarget: 3, tpRR: 115, t4: { dir: 'up' }, t1: { dir: 'up' } };
const localAlert = await alertContext.graphAlertUnderTest(testGraph, null);
assert.equal(localAlert.alertSaved, true);
assert.equal(localAlert.telegramAttempted, false);
assert.equal(savedAlert.tpRR, 115);
let telegramFinished = false;
alertContext.TG_RUNTIME.on = true;
alertContext.tgSend = async () => { await Promise.resolve(); telegramFinished = true; return { ok: true }; };
const telegramAlert = await alertContext.graphAlertUnderTest(testGraph, null);
assert.equal(telegramFinished, true);
assert.equal(telegramAlert.telegramAttempted, true);
assert.equal(telegramAlert.telegramSent, true);

console.log('Security and reliability checks passed: synchronized pages, pinned workflow actions, script syntax/CSP hashes, restricted CSP, fetch timeout/privacy settings, strict risk-input validation, OHLC validation, scan-scoped request deduplication, graph-alert regression, and no legacy Telegram persistence or inline handlers.');
console.log('Note: automated checks do not prove the absence of all vulnerabilities, replace a browser test, or validate the trading strategy.');
