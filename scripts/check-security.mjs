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
  'https://api.telegram.org',
  'https://yxssdwryiiudtfdtmxmd.supabase.co'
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
assert.match(markup, /<body\s+class="auth-locked">/i, 'The interface must start behind the authentication gate');
assert.match(markup, /id="authGate"/);
assert.match(markup, /id="authEmail" type="email"[^>]*required/);
assert.match(markup, /id="authPassword" type="password"/);
assert.match(markup, /id="authConfirm" type="password"/);
assert.match(app, /AUTH_CLIENT\.signUp\(email, password, AUTH_REDIRECT_URL\)/);
assert.match(app, /AUTH_CLIENT\.signIn\(email, password\)/);
assert.match(app, /AUTH_MODE === 'signup' && password !== \$\('#authConfirm'\)\.value/);
assert.match(app, /const AUTH_PUBLISHABLE_KEY = 'sb_publishable_[A-Za-z0-9_-]+';/, 'Only a publishable Supabase key may be embedded');
assert.doesNotMatch(app, /sb_secret_|SUPABASE_SERVICE_ROLE/i, 'A Supabase secret/service-role key must never be shipped to the browser');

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
let parsedEmptyResponse = false;
networkContext.fetch = async () => ({ ok: true, status: 204, headers: { get: () => null }, json: async () => { parsedEmptyResponse = true; throw new Error('empty response'); } });
assert.equal(await networkContext.fetchJSONUnderTest('https://www.okx.com/test'), null, '204 responses must not be JSON-parsed');
assert.equal(parsedEmptyResponse, false);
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

// Exercise the Supabase Auth REST wrapper using a stub; credentials never leave this test.
const authClientStart = app.indexOf('function createSupabaseAuthClient(');
const authClientEnd = app.indexOf('\nconst AUTH_CLIENT =', authClientStart);
assert(authClientStart >= 0 && authClientEnd > authClientStart, 'Could not isolate Supabase Auth client');
const authContext = vm.createContext({});
vm.runInContext(`${app.slice(helperStart, helperEnd)}\n${app.slice(authClientStart, authClientEnd)}\nglobalThis.createAuthClientUnderTest = createSupabaseAuthClient;\nglobalThis.normalizeAuthSessionUnderTest = normalizeAuthSession;`, authContext);
const authCalls = [];
const authClient = authContext.createAuthClientUnderTest('https://auth.test/', 'sb_publishable_test', async (url, init, source) => {
  authCalls.push({ url, init, source });
  return {};
});
await authClient.signUp('trader@example.test', 'A-strong-test-password', 'https://site.test/Trading-fof/');
assert.equal(authCalls.at(-1).url, 'https://auth.test/auth/v1/signup?redirect_to=https%3A%2F%2Fsite.test%2FTrading-fof%2F');
assert.equal(authCalls.at(-1).init.headers.apikey, 'sb_publishable_test');
assert.equal(authCalls.at(-1).init.headers.Authorization, undefined);
assert.deepEqual(JSON.parse(authCalls.at(-1).init.body), { email:'trader@example.test', password:'A-strong-test-password' });
assert.equal(authCalls.at(-1).source, 'Supabase Auth');
await authClient.signIn('trader@example.test', 'A-strong-test-password');
assert.match(authCalls.at(-1).url, /\/token\?grant_type=password$/);
await authClient.refresh('refresh-secret-test');
assert.deepEqual(JSON.parse(authCalls.at(-1).init.body), { refresh_token:'refresh-secret-test' });
await authClient.getUser('access-secret-test');
assert.equal(authCalls.at(-1).init.headers.Authorization, 'Bearer access-secret-test');
await authClient.signOut('access-secret-test');
assert.equal(authCalls.at(-1).url, 'https://auth.test/auth/v1/logout');
const authSession = authContext.normalizeAuthSessionUnderTest({ access_token:'access-token', refresh_token:'refresh-token', expires_in:3600,
  user:{ id:'user-123', email:'trader@example.test' } });
assert.equal(authSession.accessToken, 'access-token');
assert.equal(authSession.refreshToken, 'refresh-token');
assert.equal(authSession.user.email, 'trader@example.test');
assert.equal(Object.hasOwn(authSession, 'password'), false, 'Passwords must not be kept in the session record');
assert.equal(authContext.normalizeAuthSessionUnderTest({ access_token:'a', user:{ id:'user-123', email:'trader@example.test' } }), null);

// A completed refresh must not resurrect the session if logout happened while it was pending.
const renewStart = app.indexOf('async function authRenewSession(expected){');
const renewEnd = app.indexOf('\nfunction scheduleAuthRefresh(', renewStart);
assert(renewStart >= 0 && renewEnd > renewStart, 'Could not isolate session renewal');
let resolveRefresh;
let persistedAfterLogout = 0, unlockedAfterLogout = 0;
const liveSession = { ...authSession, expiresAt:Math.floor(Date.now()/1000)+3600 };
authContext.AUTH_SESSION = liveSession;
authContext.AUTH_GENERATION = 0;
authContext.AUTH_REFRESHING = false;
authContext.AUTH_REFRESH_TIMER = null;
authContext.AUTH_CLIENT = { refresh:()=>new Promise(resolve=>{ resolveRefresh = resolve; }) };
authContext.authSaveSession = session=>{ persistedAfterLogout++; return { session, persisted:true }; };
authContext.authUnlock = ()=>{ unlockedAfterLogout++; };
vm.runInContext(`${app.slice(renewStart, renewEnd)}\nglobalThis.renewAuthSessionUnderTest = authRenewSession;`, authContext);
const pendingRefresh = authContext.renewAuthSessionUnderTest(liveSession);
assert.equal(authContext.AUTH_REFRESHING, true);
authContext.AUTH_GENERATION++;
authContext.AUTH_SESSION = null;
resolveRefresh({ access_token:'new-access', refresh_token:'new-refresh', expires_in:3600,
  user:{ id:'user-123', email:'trader@example.test' } });
await pendingRefresh;
assert.equal(authContext.AUTH_SESSION, null, 'A stale refresh must not restore a logged-out user');
assert.equal(persistedAfterLogout, 0);
assert.equal(unlockedAfterLogout, 0);
assert.equal(authContext.AUTH_REFRESHING, false);

// Verify stored-session restore, expiry refresh, and stale-response cancellation.
const restoreStart = app.indexOf('async function authRestoreSession(){');
const restoreEnd = app.indexOf('\nasync function authHandleSubmit(', restoreStart);
const normalizeStart = app.indexOf('function normalizeAuthSession(raw){');
const normalizeEnd = app.indexOf('\nconst AUTH_CLIENT =', normalizeStart);
assert(restoreStart >= 0 && restoreEnd > restoreStart && normalizeStart >= 0 && normalizeEnd > normalizeStart,
  'Could not isolate session restoration');
let restoreCandidate = null;
const restoreUnlocks = [], restoreMessages = [], busyStates = [];
const restoreContext = vm.createContext({
  AUTH_SESSION_KEY:'test_auth_session',
  storageJSON:(_key, fallback)=>restoreCandidate ?? fallback,
  authSetBusy:busy=>busyStates.push(busy),
  authSetStatus:()=>{},
  authSaveSession:raw=>{
    const session = restoreContext.normalizeAuthSessionUnderTest(raw);
    if(!session) return null;
    restoreContext.AUTH_SESSION = session;
    return { session, persisted:true };
  },
  authClearSession:()=>{ restoreContext.AUTH_GENERATION++; restoreContext.AUTH_SESSION = null; },
  authUnlock:session=>restoreUnlocks.push(session),
  authShowGate:message=>restoreMessages.push(message)
});
vm.runInContext(`${app.slice(helperStart, helperEnd)}\n${app.slice(normalizeStart, normalizeEnd)}\n${app.slice(restoreStart, restoreEnd)}\nglobalThis.normalizeAuthSessionUnderTest = normalizeAuthSession;\nglobalThis.restoreAuthSessionUnderTest = authRestoreSession;`, restoreContext);
const currentSession = { ...authSession, expiresAt:Math.floor(Date.now()/1000)+3600 };
restoreCandidate = currentSession;
restoreContext.AUTH_RESTORING = false;
restoreContext.AUTH_RESTORE_PENDING = false;
restoreContext.AUTH_GENERATION = 0;
restoreContext.AUTH_CLIENT = { getUser:async token=>{
  assert.equal(token, currentSession.accessToken);
  return { id:currentSession.user.id, email:currentSession.user.email };
}, refresh:async()=>{ throw new Error('Unexpected refresh'); } };
await restoreContext.restoreAuthSessionUnderTest();
assert.equal(restoreUnlocks.length, 1, 'A valid stored session should unlock after user verification');
assert.equal(restoreContext.AUTH_SESSION.user.email, currentSession.user.email);
assert.deepEqual(busyStates, [true, false]);
const expiredSession = { ...currentSession, expiresAt:Math.floor(Date.now()/1000)-5 };
restoreCandidate = expiredSession;
restoreUnlocks.length = 0; busyStates.length = 0;
let refreshRestoreCalls = 0;
restoreContext.AUTH_GENERATION = 0;
restoreContext.AUTH_CLIENT = {
  refresh:async token=>{
    refreshRestoreCalls++;
    assert.equal(token, expiredSession.refreshToken);
    return { access_token:'fresh-access', refresh_token:'fresh-refresh', expires_in:3600,
      user:{ id:currentSession.user.id, email:currentSession.user.email } };
  },
  getUser:async token=>({ id:currentSession.user.id, email:currentSession.user.email })
};
await restoreContext.restoreAuthSessionUnderTest();
assert.equal(refreshRestoreCalls, 1, 'An expired access token should be refreshed before verification');
assert.equal(restoreUnlocks.length, 1);
assert.equal(restoreContext.AUTH_SESSION.accessToken, 'fresh-access');
restoreCandidate = currentSession;
restoreUnlocks.length = 0; busyStates.length = 0;
let releaseUserCheck;
restoreContext.AUTH_GENERATION = 0;
restoreContext.AUTH_SESSION = null;
restoreContext.AUTH_CLIENT = { getUser:()=>new Promise(resolve=>{ releaseUserCheck = resolve; }), refresh:async()=>null };
const staleRestore = restoreContext.restoreAuthSessionUnderTest();
restoreContext.AUTH_GENERATION++;
releaseUserCheck({ id:currentSession.user.id, email:currentSession.user.email });
await staleRestore;
assert.equal(restoreUnlocks.length, 0, 'A session restore invalidated by logout must not unlock the application');
assert.equal(restoreContext.AUTH_SESSION, null);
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

console.log('Security and reliability checks passed: synchronized pages, pinned workflow actions, script syntax/CSP hashes, restricted CSP, fetch timeout/privacy settings, strict risk-input validation, OHLC validation, mocked Supabase Auth REST calls/session restoration and normalization, logout-refresh race protection, scoped candle-request deduplication, graph-alert regression, and no browser service-role key or legacy Telegram persistence.');
console.log('Note: automated checks do not prove the absence of all vulnerabilities, replace a browser/authentication test, enforce server-side access control, or validate the trading strategy.');
