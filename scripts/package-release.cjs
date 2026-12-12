/* Deterministic, allowlisted GitHub release package. No runtime dependencies. */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const FILES = Object.freeze([
  'manifest.json', 'background.js', 'public_suffix_list.dat',
  'LICENSE', 'src/shared/common.js', 'src/shared/theme.js', 'src/shared/theme.css',
  'src/background/toolbar.js', 'src/background/routing.js', 'src/background/profiles.js',
  'src/background/diagnostics.js', 'src/background/auto-detect.js', 'src/background/backup.js',
  'options.html', 'src/options/options.css', 'src/options/strings.js',
  'src/options/sites.js', 'src/options/options.js',
  'popup.html', 'src/popup/popup.css', 'src/popup/strings.js', 'src/popup/popup.js',
  'fonts/fonts.css', 'fonts/fredoka.ttf', 'fonts/nunito.ttf',
  'fonts/Fredoka-OFL.txt', 'fonts/Nunito-OFL.txt',
  'icons/icon16.png', 'icons/icon48.png', 'icons/icon128.png'
]);
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const value of bytes) { crc ^= value; for (let bit=0; bit<8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
  return (crc ^ 0xffffffff) >>> 0;
}
function buildPackage(root) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root,'manifest.json')));
  const pkg = JSON.parse(fs.readFileSync(path.join(root,'package.json')));
  if (manifest.version !== pkg.version || !/^\d+\.\d+\.\d+$/.test(manifest.version)) throw new Error('Manifest and package versions must match');
  const local = [], directory = [], files = []; let offset = 0;
  for (const name of FILES) {
    const file = path.join(root,name), stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Expected a regular runtime file: '+name);
    const data = fs.readFileSync(file), zipped = zlib.deflateRawSync(data,{level:9}), filename = Buffer.from(name), crc = crc32(data);
    const header = Buffer.alloc(30); header.writeUInt32LE(0x04034b50,0); header.writeUInt16LE(20,4); header.writeUInt16LE(0x800,6); header.writeUInt16LE(8,8); header.writeUInt16LE(0x5021,12); header.writeUInt32LE(crc,14); header.writeUInt32LE(zipped.length,18); header.writeUInt32LE(data.length,22); header.writeUInt16LE(filename.length,26);
    const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50,0); entry.writeUInt16LE(20,4); entry.writeUInt16LE(20,6); entry.writeUInt16LE(0x800,8); entry.writeUInt16LE(8,10); entry.writeUInt16LE(0x5021,14); entry.writeUInt32LE(crc,16); entry.writeUInt32LE(zipped.length,20); entry.writeUInt32LE(data.length,24); entry.writeUInt16LE(filename.length,28); entry.writeUInt32LE(offset,42);
    local.push(header,filename,zipped); directory.push(entry,filename); offset += header.length+filename.length+zipped.length;
    files.push({path:name,bytes:data.length,sha256:crypto.createHash('sha256').update(data).digest('hex')});
  }
  const end=Buffer.alloc(22), size=directory.reduce((sum,bytes)=>sum+bytes.length,0);
  end.writeUInt32LE(0x06054b50,0); end.writeUInt16LE(FILES.length,8); end.writeUInt16LE(FILES.length,10); end.writeUInt32LE(size,12); end.writeUInt32LE(offset,16);
  const bytes = Buffer.concat([...local,...directory,end]);
  return {bytes,version:manifest.version,files,sha256:crypto.createHash('sha256').update(bytes).digest('hex')};
}
function writePackage(root) {
  const result=buildPackage(root), directory=path.join(root,'dist'); fs.mkdirSync(directory,{recursive:true});
  const name='surfflow-'+result.version+'.zip';
  fs.writeFileSync(path.join(directory,name),result.bytes);
  fs.writeFileSync(path.join(directory,name+'.sha256'),result.sha256+'  '+name+'\n');
  fs.writeFileSync(path.join(directory,'release-manifest.json'),JSON.stringify({version:result.version,archive:name,sha256:result.sha256,files:result.files},null,2)+'\n');
  console.log(JSON.stringify({archive:path.join(directory,name),files:result.files.length,bytes:result.bytes.length,sha256:result.sha256},null,2));
  return result;
}
if(require.main===module) writePackage(path.resolve(__dirname,'..'));
module.exports={FILES,buildPackage,writePackage};
