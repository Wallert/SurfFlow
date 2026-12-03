/* Real extension screenshots with local demonstration data, never a user profile. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createFixtures } = require('../tests/proxy-fixtures.cjs');
const { launchExtension } = require('../tests/browser-extension.cjs');

async function main() {
  const root = path.resolve(__dirname, '..');
  const assets = path.join(root, 'release', 'assets');
  const qa = path.resolve(process.env.SCREENSHOT_DIR || path.join(root, 'release', 'validation', 'ui'));
  fs.mkdirSync(assets, { recursive: true }); fs.mkdirSync(qa, { recursive: true });
  const fixture = await createFixtures();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'surfflow-capture-'));
  let app;
  const errors = [];
  try {
    app = await launchExtension(profile, ['--ignore-certificate-errors-spki-list=' + fixture.spki]);
    app.page.on('pageerror', error => errors.push(error.message));
    app.page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await app.page.setViewportSize({ width: 1280, height: 800 });
    await app.page.evaluate(() => document.fonts.ready);
    const normalMotion = await app.page.evaluate(async () => {
      const logo = document.querySelector('.logo-image'), animation = logo.getAnimations()[0];
      if (!animation) return { running: false, travel: 0 };
      const running = animation.playState === 'running';
      animation.pause(); animation.currentTime = 0;
      await new Promise(requestAnimationFrame); const start = logo.getBoundingClientRect().top;
      animation.currentTime = Number(animation.effect.getTiming().duration) / 2;
      await new Promise(requestAnimationFrame); const travel = start - logo.getBoundingClientRect().top;
      animation.play(); return { running, travel };
    });
    assert.ok(normalMotion.running && Math.abs(normalMotion.travel - 4) < 0.1, 'The header wave moves gently by four pixels');
    await app.page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await app.page.locator('.logo-image').evaluate(el => el.getAnimations().length), 0, 'Reduced motion suppresses the decorative movement');
    assert.ok((await app.send({ action: 'SAVE_PROXY_CONFIG', config: fixture.config('http') })).success);
    assert.ok((await app.send({ action: 'REPLACE_SITES', sites: ['cloudflare.com', 'example.com', 'wikipedia.org', 'reddit.com'] })).success);
    assert.ok((await app.send({ action: 'SET_PROXY_ENABLED', enabled: true })).success);
    await app.page.evaluate(() => chrome.storage.local.set({ autoDetect: false, language: 'en' }));
    await app.page.reload();
    await app.page.evaluate(() => document.fonts.ready);
    const fonts = await app.page.evaluate(() => [...document.fonts].map(font => ({ family: font.family, status: font.status })));
    assert.ok(fonts.some(font => font.family === 'Fredoka' && font.status === 'loaded'));
    assert.ok(fonts.some(font => font.family === 'Nunito' && font.status === 'loaded'));
    await app.page.locator('.proxy-profile-button').first().click();
    await app.page.locator('#btn-test-connection').click();
    await app.page.locator('#last-test.is-success').waitFor({ state: 'visible' });
    if (await app.page.locator('.accordion-header').getAttribute('aria-expanded') === 'true') await app.page.locator('.accordion-header').click();
    await app.page.locator('.main-content').evaluate(el => { el.scrollTop = 0; });
    await app.page.screenshot({ path: path.join(assets, '01-proxy-en-1280x800.png') });
    await app.page.locator('#tab-link-sites').click();
    await app.page.screenshot({ path: path.join(assets, '02-sites-en-1280x800.png') });
    const backup = { format: 'surfflow-backup', version: 1, settings: { proxyConfig: { type: 'socks5', host: '127.0.0.1', port: 9150 }, proxySites: ['example.com', 'wikipedia.org', 'reddit.com'] } };
    await app.page.locator('#backup-file').setInputFiles({ name: 'demo-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
    await app.page.locator('#backup-preview').waitFor({ state: 'visible' });
    await app.page.screenshot({ path: path.join(assets, '03-backup-en-1280x800.png') });
    await app.page.setViewportSize({ width: 375, height: 800 });
    await app.page.screenshot({ path: path.join(qa, 'backup-narrow.png'), fullPage: true });
    assert.ok(await app.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Backup has no horizontal overflow');
    await app.page.locator('#btn-cancel-backup').click();
    await app.page.locator('#tab-link-proxy').click();
    await app.page.locator('#proxy-host').fill('');
    await app.page.locator('#btn-save-proxy').click();
    await app.page.screenshot({ path: path.join(qa, 'proxy-error-narrow.png'), fullPage: true });
    assert.ok(await app.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Error state has no horizontal overflow');
    assert.deepEqual(errors, [], 'Real extension screenshots have no page/console errors');
    await app.context.close(); app = null;

    const { chromium } = require('playwright');
    const browser = await chromium.launch({ headless: true, ...(process.env.EXTENSION_BROWSER ? { executablePath: process.env.EXTENSION_BROWSER } : {}) });
    try {
      const page = await browser.newPage({ viewport: { width: 440, height: 280 }, deviceScaleFactor: 1 });
      const logo = fs.readFileSync(path.join(root, 'icons', 'icon128.png')).toString('base64');
      const fredoka = fs.readFileSync(path.join(root, 'fonts', 'fredoka.ttf')).toString('base64');
      const nunito = fs.readFileSync(path.join(root, 'fonts', 'nunito.ttf')).toString('base64');
      await page.setContent(`<!doctype html><html lang="en"><meta charset="utf-8"><title>SurfFlow</title><style>
        @font-face{font-family:Fredoka;src:url(data:font/ttf;base64,${fredoka});font-weight:300 700}@font-face{font-family:Nunito;src:url(data:font/ttf;base64,${nunito});font-weight:200 1000}
        *{box-sizing:border-box}body{margin:0;background:#f0f3f8;color:#2d3748;font-family:Nunito,'Segoe UI',sans-serif;width:440px;height:280px;padding:32px;display:flex;flex-direction:column}
        header{display:flex;align-items:center;gap:12px}img{width:40px;height:40px}h1{margin:0;font-family:Fredoka,Nunito,sans-serif;font-size:30px;font-weight:700;letter-spacing:-1px}h1 span{color:#10b981}
        h2{margin:26px 0 10px;max-width:360px;font-family:Fredoka,Nunito,sans-serif;font-size:24px;line-height:1.2;font-weight:600;letter-spacing:-.5px}p{margin:0;color:#718096;font-size:14px;line-height:1.5;max-width:330px}footer{margin-top:auto;color:#10b981;font-size:11px;font-weight:600;letter-spacing:.35px}
      </style><body><header><img alt="" src="data:image/png;base64,${logo}"><h1>Surf<span>Flow</span></h1></header><h2>Your websites.<br>Your proxy.</h2><p>Choose the domains to route through<br>your own proxy server.</p><footer>HTTP · HTTPS · SOCKS4 · SOCKS5</footer></body></html>`);
      await page.locator('img').evaluate(image => image.decode());
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: path.join(assets, 'promo-440x280.png') });
    } finally { await browser.close(); }
    fs.copyFileSync(path.join(root, 'icons', 'icon128.png'), path.join(assets, 'icon-128.png'));
    const result = { version: JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'))).version, errors, fonts, normalMotion, reducedMotion: 'suppressed', screenshots: 5, horizontalOverflow: false };
    if (process.env.VISUAL_REPORT) fs.writeFileSync(process.env.VISUAL_REPORT, JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify(result, null, 2));
  } finally {
    if (app) await app.context.close();
    await fixture.close();
    if (path.dirname(profile) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('surfflow-capture-')) throw new Error('Unexpected screenshot profile');
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
