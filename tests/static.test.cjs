const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
test('Extension pages comply with strict packaged-script/style CSP', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json')));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(!manifest.content_security_policy.extension_pages.includes('unsafe-inline'));
  for (const name of ['popup.html', 'options.html']) {
    const html = fs.readFileSync(path.join(root, name), 'utf8');
    assert.ok(!/\bstyle\s*=|\bon\w+\s*=|<style\b/i.test(html), name + ' contains inline styling or handlers');
    const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(match => match[1]);
    const page = name.replace('.html', '');
    assert.equal(scripts[0], 'src/shared/common.js');
    assert.equal(scripts.at(-1), 'src/' + page + '/' + page + '.js');
    const { FILES } = require('../scripts/package-release.cjs');
    for (const [, asset] of html.matchAll(/(?:src|href)="([^"#]+\.(?:js|css|png))"/g)) {
      assert.ok(fs.existsSync(path.join(root, asset)) && FILES.includes(asset), asset);
    }
  }
});
test('Declared icon assets have the correct PNG dimensions', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json')));
  for (const [size, file] of Object.entries(manifest.icons)) {
    const png = fs.readFileSync(path.join(root, file));
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16), Number(size)); assert.equal(png.readUInt32BE(20), Number(size));
  }
});
test('Main text and dark actions meet text contrast requirements', () => {
  function luminance(color) {
    return color.match(/\w\w/g).map(c => parseInt(c, 16) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4).reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0);
  }
  function contrast(a, b) { const values = [luminance(a), luminance(b)].sort((x, y) => y - x); return (values[0] + .05) / (values[1] + .05); }
  for (const file of ['src/popup/popup.css', 'src/options/options.css', 'src/shared/theme.css']) {
    const css = fs.readFileSync(path.join(root, file), 'utf8');
    const token = name => css.match(new RegExp('--' + name + ': #([a-f0-9]{6})'))[1];
    // The user explicitly restored the original mint/rose palette and white
    // action labels. Those legacy accent pairs are not an AA contrast claim.
    assert.ok(contrast(token('clay-text'), token('clay-bg')) >= 4.5);
    assert.ok(contrast(token('btn-dark-bg'), 'ffffff') >= 4.5);
    if (file === 'src/shared/theme.css') {
      assert.ok(contrast(token('clay-text-muted'), token('clay-card-bg')) >= 4.5);
      assert.ok(contrast(token('ink'), token('mint-primary')) >= 4.5);
    }
    assert.ok(!css.includes('var(--text-primary)'));
  }
});
