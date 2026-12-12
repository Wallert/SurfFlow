const { test } = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../src/shared/common.js');
const { evaluatePAC } = require('./harness.cjs');
const config = { type: 'socks5', host: '127.0.0.1', port: 9150 };
for (const host of ['example.com', 'EXAMPLE.COM', 'example.com.', 'sub.example.com', 'sub.example.com.']) {
  test('PAC protects equivalent hostname ' + host, () => assert.equal(evaluatePAC(Core.buildPACScript(['example.com'], config), host), 'SOCKS5 127.0.0.1:9150'));
}
for (const host of ['evil-example.com', 'example.com.attacker.test', 'notexample.com', 'unrelated.test']) {
  test('PAC excludes lookalike ' + host, () => assert.equal(evaluatePAC(Core.buildPACScript(['example.com'], config), host), 'DIRECT'));
}
test('Unicode domains normalize to IDNA and root dots normalize', () => {
  assert.equal(Core.normalizeDomain(' WWW.МІЙСАЙТ.УКР. '), 'xn--80arbj0ai9k.xn--j1amh');
  assert.equal(Core.matchesSite('sub.example.com.', ['example.com']), true);
});
test('Invalid nonempty bulk lines abort instead of dropping intended routes', () => {
  assert.throws(() => Core.parseSiteList('example.com\nhttps://invalid.test/path\nother.test'), /2/);
  assert.deepEqual(Core.parseSiteList('EXAMPLE.com.\nwww.example.com\n\nother.test'), ['example.com', 'other.test']);
});
test('Repeated www labels preserve their scope through storage, backup and PAC', () => {
  const sites = Core.parseSiteList('WWW.WWW.Example.com.');
  const restored = Core.parseBackup(Core.createBackup({proxySites:sites,proxyConfig:config})).proxySites;
  assert.deepEqual(restored, sites);
  assert.equal(evaluatePAC(Core.buildPACScript(restored, config), 'www.www.example.com'), 'SOCKS5 127.0.0.1:9150');
  assert.equal(evaluatePAC(Core.buildPACScript(restored, config), 'mail.example.com'), 'DIRECT');
});
test('A bare IPv6 host cannot be imported as a provider string with credentials', () => {
  assert.equal(Core.parseProxyString('2001:1234:abcd::1'), null);
  assert.equal(Core.normalizeProxyHost('2001:1234:abcd::1'), '[2001:1234:abcd::1]');
  assert.deepEqual(Core.parseProxyString('[::1]:80'), {host:'[::1]',port:80,username:'',password:''});
});
test('Bulk input and message schemas cannot silently become an empty list', () => {
  assert.throws(() => Core.normalizeSites('example.com'));
  assert.throws(() => Core.normalizeSites(['example.com', 'bad_domain.test']));
});
test('Proxy import preserves colons and at signs in passwords', () => {
  assert.deepEqual(Core.parseProxyString('user:pa:ss@word@proxy.test:8080'), { host: 'proxy.test', port: 8080, username: 'user', password: 'pa:ss@word' });
  assert.equal(Core.parseProxyString('proxy.test:8080:user:pa:ss').password, 'pa:ss');
  assert.deepEqual(Core.parseProxyString('203.0.113.10:8080:user:pa:ss@word'), { host: '203.0.113.10', port: 8080, username: 'user', password: 'pa:ss@word' });
  assert.equal(Core.parseProxyString('proxy.test:8080:user:pass\nother.test:3128:user:pass'), null);
});
test('Proxy import supports IPv6 and explicit type', () => {
  assert.deepEqual(Core.parseProxyString('https://user:pa%3Ass@[2001:db8::1]:8443'), { host: '[2001:db8::1]', port: 8443, username: 'user', password: 'pa:ss', type: 'https' });
});
test('An explicit scheme must be supported before credentials are parsed', () => {
  for (const scheme of ['socks5h', 'FTP', 'custom+proxy', 'x-proxy.v1', 'constructor']) {
    for (const endpoint of ['proxy.test:1080', 'demo:sample@proxy.test:1080']) {
      assert.throws(() => Core.parseProxyString(scheme + '://' + endpoint), /Unsupported proxy scheme/);
    }
  }
  assert.equal(Core.parseProxyString('SoCkS5://proxy.test:1080').type, 'socks5');
  assert.equal(Core.parseProxyString('proxy.test:8080:user:ftp://example').password, 'ftp://example');
});
test('Proxy paste rejects ambiguous endpoints while accepting an explicit URI or a single valid interpretation', () => {
  assert.throws(() => Core.parseProxyString('alice:123:abc@proxy.example:8080'), /Ambiguous proxy string/);
  const config = Core.parseProxyString('https://alice:123:abc@proxy.example:8080');
  assert.deepEqual(config, { type: 'https', host: 'proxy.example', port: 8080, username: 'alice', password: '123:abc' });
  assert.equal(Core.parseProxyString('alice:99999:abc@proxy.example:8080').host, 'proxy.example');
  assert.equal(Core.parseProxyString('proxy.example:8080:user:pw@host:99999').password, 'pw@host:99999');
});
test('Site entry rejects implicit direct destinations while allowing local proxy endpoints', () => {
  for (const host of ['localhost', 'WWW.Localhost.', 'app.localhost', '127.255.0.42', '127.1', '0x7f000001', '169.254.255.255', '0.0.0.0']) {
    assert.throws(() => Core.parseSiteList('example.com\n' + host), /Line 2.*directly/);
    assert.throws(() => Core.normalizeSites([host]), /directly/);
  }
  const routable = ['127.example.com', '169.254.example.com', 'localhost.example', '169.253.1.1', '192.168.0.1'];
  assert.deepEqual(Core.normalizeSites(routable), routable);
  assert.equal(Core.validateProxyConfig(config).host, '127.0.0.1');
});
test('Plain imported passwords retain literal percent characters and escapes', () => {
  assert.equal(Core.parseProxyString('user:100%secret%3A@proxy.test:8080').password, '100%secret%3A');
});
for (const value of ['proxy.test:8080junk', 'proxy.test:0', 'proxy.test:65536', 'user:pass@proxy.test:abc']) {
  test('Import rejects malformed endpoint ' + value, () => assert.equal(Core.parseProxyString(value), null));
}
test('Configuration rejects malformed IPv6 and host/PAC injection', () => {
  for (const host of ['[::not-ip]', '[::1]:8080', 'proxy.test:8080', 'proxy; DIRECT', 'x\"; return \"DIRECT']) assert.throws(() => Core.validateProxyConfig({ ...config, host }));
});
test('SOCKS authentication fails explicitly and HTTP allows an empty password', () => {
  assert.throws(() => Core.validateProxyConfig({ ...config, username: 'user', password: 'pass' }), /SOCKS/);
  assert.equal(Core.validateProxyConfig({ ...config, type: 'http', username: 'user', password: '' }).password, '');
});
test('PAC routes Cloudflare hosts only under user-selected domain rules', () => {
  const pac = Core.buildPACScript(['example.com'], config);
  assert.equal(evaluatePAC(pac, 'example.com.'), 'SOCKS5 127.0.0.1:9150');
  assert.equal(evaluatePAC(pac, 'cloudflare.com'), 'DIRECT');
  assert.equal(evaluatePAC(pac, 'www.cloudflare.com'), 'DIRECT');
});
test('Diagnostic PAC routes only cloudflare.com to the candidate while preserving active sites', () => {
  const candidate = { type: 'http', host: 'candidate.proxy', port: 3128 };
  const activePac = Core.buildDiagnosticPACScript(candidate, ['example.com', 'cloudflare.com'], config);
  assert.equal(evaluatePAC(activePac, 'cloudflare.com'), 'PROXY candidate.proxy:3128');
  assert.equal(evaluatePAC(activePac, 'CLOUDFLARE.COM.'), 'PROXY candidate.proxy:3128');
  assert.equal(evaluatePAC(activePac, 'www.cloudflare.com'), 'SOCKS5 127.0.0.1:9150');
  assert.equal(evaluatePAC(activePac, 'sub.example.com.'), 'SOCKS5 127.0.0.1:9150');
  assert.equal(evaluatePAC(activePac, 'unrelated.test'), 'DIRECT');
  const disabledPac = Core.buildDiagnosticPACScript(candidate);
  assert.equal(evaluatePAC(disabledPac, 'cloudflare.com'), 'PROXY candidate.proxy:3128');
  assert.equal(evaluatePAC(disabledPac, 'www.cloudflare.com'), 'DIRECT');
  assert.equal(evaluatePAC(disabledPac, 'example.com'), 'DIRECT');
});
test('Indexed PAC matches large rule lists by whole labels and ignores inherited keys', () => {
  const sites = Array.from({length:20_000}, (_, index) => 'site-' + index + '.test');
  const pac = Core.buildPACScript(sites, config);
  assert.equal(evaluatePAC(pac, 'sub.SITE-19999.test.'), 'SOCKS5 127.0.0.1:9150');
  assert.equal(evaluatePAC(pac, 'not-site-19999.test'), 'DIRECT');
  assert.equal(evaluatePAC(pac, 'sub.constructor'), 'DIRECT');
});
