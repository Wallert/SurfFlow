const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const source=['common.js','toolbar.js','background.js','options.js','popup.js'];
for(const directory of ['scripts','tests']) source.push(...fs.readdirSync(path.join(root,directory)).filter(name=>name.endsWith('.cjs')).map(name=>directory+'/'+name));
for(const file of source) execFileSync(process.execPath,['--check',file],{cwd:root,stdio:'inherit',windowsHide:true});
const tests=fs.readdirSync(path.join(root,'tests')).filter(name=>name.endsWith('.test.cjs')).map(name=>'tests/'+name);
execFileSync(process.execPath,['--test',...tests],{cwd:root,stdio:'inherit',windowsHide:true});
