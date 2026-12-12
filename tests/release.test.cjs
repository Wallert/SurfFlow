const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {FILES,buildPackage}=require('../scripts/package-release.cjs');
const root=path.resolve(__dirname,'..');
test('Validation reports omit local filesystem locations', () => {
  const directory = path.join(root, 'release', 'validation');
  for (const file of fs.readdirSync(directory).filter(name => name.endsWith('.json'))) {
    const report = JSON.parse(fs.readFileSync(path.join(directory, file), 'utf8'));
    assert.doesNotMatch(JSON.stringify(report), /[a-z]:[\\/]+Users[\\/]|\/(?:Users|home)\//i, file);
    assert.ok(!Object.hasOwn(report, 'assets') && !Object.hasOwn(report, 'qa'), file);
  }
});
test('Release package is reproducible and contains only the runtime allowlist',()=>{
  const first=buildPackage(root),second=buildPackage(root);
  assert.deepEqual(first.bytes,second.bytes); assert.equal(first.sha256,second.sha256);
  assert.equal(first.bytes.readUInt32LE(0),0x04034b50);
  assert.equal(first.bytes.readUInt16LE(first.bytes.length-14),FILES.length);
  assert.ok(!first.files.some(file=>/tests|scripts|\.pem|\.md|node_modules/.test(file.path)));
  assert.ok(first.files.some(file=>file.path==='manifest.json'));
});
test('Release packaging refuses inconsistent versions',()=>{
  const fixture=fs.mkdtempSync(path.join(os.tmpdir(),'surfflow-package-'));
  try{
    for(const name of FILES){fs.mkdirSync(path.dirname(path.join(fixture,name)),{recursive:true});fs.copyFileSync(path.join(root,name),path.join(fixture,name));}
    fs.writeFileSync(path.join(fixture,'package.json'),JSON.stringify({version:'0.0.0'}));
    assert.throws(()=>buildPackage(fixture),/versions must match/);
  }finally{fs.rmSync(fixture,{recursive:true,force:true});}
});

test('Package includes the MIT license and retains third-party notices', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.license, 'MIT');
  for (const file of ['LICENSE', 'fonts/Fredoka-OFL.txt', 'fonts/Nunito-OFL.txt', 'public_suffix_list.dat']) {
    assert.ok(FILES.includes(file), file);
  }
  assert.match(fs.readFileSync(path.join(root, 'LICENSE'), 'utf8'), /^MIT License/);
});
