// Run with node --test tests/turn.test.cjs, without contacting a TURN provider.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const source = readFileSync(join(__dirname, '..', 'src/network.js'), 'utf8');
const ice = source.split('// Network (ICE).')[1].split('// End ICE configuration.')[0];
const fixture = { urls: 'turns:relay.invalid:443?transport=tcp', username: 'test', credential: 'fixture' };
const payload = () => ({ expiresAt: Date.now() + 600000, iceServers: [fixture] });

function setup({ path, search = '', request, origin = 'https://game.invalid' } = {}) {
  let calls = 0;
  const helper = ice.slice(ice.indexOf('const TURN_CREDENTIALS_PATH'));
  const code = path === undefined ? helper :
    helper.replace("const TURN_CREDENTIALS_PATH = ''", 'const TURN_CREDENTIALS_PATH = ' + JSON.stringify(path));
  const options = runInNewContext(code + '\npeerOptions', {
    location: new URL(origin + '/' + search), URL, URLSearchParams, AbortController,
    setTimeout: callback => setTimeout(callback, 25), clearTimeout,
    fetch: (...args) => { calls++; return request(...args); },
  });
  return { options, calls: () => calls };
}

function checkDirect(options) {
  assert.equal(options.config.iceTransportPolicy, 'all');
  const servers = options.config.iceServers;
  assert.equal(servers.length, 3);
  assert.ok(servers.every(s => /^stun:/.test(s.urls) && !s.username && !s.credential));
}

test('static build ignores URL-supplied issuers and preserves signaling overrides', async () => {
  const env = setup({ search: '?turn=https://attacker.invalid&peer=127.0.0.1:9100' });
  const opts = await env.options();
  checkDirect(opts);
  assert.equal(opts.host, '127.0.0.1');
  assert.equal(opts.port, 9100);
  assert.equal(opts.path, '/myapp');
  assert.equal(opts.secure, false);
  assert.equal(env.calls(), 0);
  assert.equal(await setup({ search: '?relay=1' }).options(), null);
});

test('a configured issuer requires HTTPS and a same-origin path without query tokens', async () => {
  for (const config of [{ path: '//elsewhere.invalid/ice' }, { path: '/ice?key=example' },
    { path: 'https://elsewhere.invalid' }, { path: '/ice', origin: 'http://game.invalid' }]) {
    const env = setup(config);
    checkDirect(await env.options());
    assert.equal(env.calls(), 0);
  }
});

test('uses fresh data on reconnect and keeps only valid authenticated TURN URLs', async () => {
  let observed;
  const env = setup({ path: '/ice', search: '?relay=1&turn=https://attacker.invalid', request: (url, init) => {
    observed = { url, init };
    return { ok: true, json: () => ({ ...payload(), iceServers: [
      { ...fixture, urls: [fixture.urls, 'https://attacker.invalid', 'turn:invalid:99999'] },
      { ...fixture, urls: 'turn:relay.invalid:80' }, { urls: fixture.urls }, null,
    ] }) };
  } });
  const opts = await env.options();
  assert.equal(observed.url.href, 'https://game.invalid/ice');
  assert.equal(observed.init.method, 'POST');
  assert.equal(observed.init.mode, 'same-origin');
  assert.equal(observed.init.redirect, 'error');
  assert.equal(observed.init.cache, 'no-store');
  assert.equal(observed.init.referrerPolicy, 'no-referrer');
  assert.equal(opts.config.iceTransportPolicy, 'relay');
  const relays = opts.config.iceServers.filter(s => s.credential);
  assert.equal(relays.length, 2);
  assert.equal(relays[0].urls.length, 1);
  assert.equal(relays[0].urls[0], fixture.urls);
  await env.options();
  assert.equal(env.calls(), 2);
});

test('timeouts, denied requests and invalid data keep direct mode and fail closed in relay mode', async () => {
  for (const request of [
    () => { throw Error('offline'); }, () => ({ ok: false }),
    () => ({ ok: true, json: () => { throw Error('malformed'); } }),
    () => ({ ok: true, json: () => ({ ...payload(), expiresAt: Date.now() - 1 }) }),
    () => ({ ok: true, json: () => ({ ...payload(), expiresAt: Date.now() + 864000000 }) }),
    () => ({ ok: true, json: () => ({ ...payload(), iceServers: [{ ...fixture, credential: '' }] }) }),
    (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Error('timeout')))),
  ]) {
    checkDirect(await setup({ path: '/ice', request }).options());
    assert.equal(await setup({ path: '/ice', request, search: '?relay=1' }).options(), null);
  }
});
