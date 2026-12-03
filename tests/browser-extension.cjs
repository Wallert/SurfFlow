const { chromium } = require('playwright');
const path = require('node:path');

async function launchExtension(profile, extraArgs = []) {
  const root = process.env.EXTENSION_ROOT ? path.resolve(process.env.EXTENSION_ROOT) : path.resolve(__dirname, '..');
  const context = await chromium.launchPersistentContext(profile, {
    headless: true,
    ignoreDefaultArgs: ['--disable-extensions'],
    ...(process.env.EXTENSION_BROWSER ? { executablePath: process.env.EXTENSION_BROWSER } : { channel: 'chromium' }),
    args: ['--enable-automation', '--enable-unsafe-extension-debugging', '--disable-background-networking', ...extraArgs]
  });
  try {
  context.setDefaultTimeout(10000);
  let worker = context.serviceWorkers().find(item => item.url().endsWith('/background.js'));
  const browserSession = await context.browser().newBrowserCDPSession();
  console.log((await browserSession.send('Browser.getVersion')).product);
  if (!worker) {
    // Current branded Chrome requires the explicit CDP development loader.
    try {
      let timer;
      try { await Promise.race([browserSession.send('Extensions.loadUnpacked', { path: root, enableInIncognito: true }), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('CDP extension loading timed out')), 10000); })]); }
      finally { clearTimeout(timer); }
    }
    catch (error) { throw new Error('Browser could not load the unpacked test extension: ' + error.message); }
    worker = context.serviceWorkers().find(item => item.url().endsWith('/background.js'));
  }
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 });
  await worker.evaluate(() => ready);
  const page = await context.newPage(); await page.goto(worker.url().replace('background.js', 'options.html'));
  const send = message => page.evaluate(payload => chrome.runtime.sendMessage(payload), message);
  return { context, worker, page, send, browserSession };
  } catch (error) { await context.close(); throw error; }
}
module.exports = { launchExtension };
