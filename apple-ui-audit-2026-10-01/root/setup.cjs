const fs=require('fs');
const root='/Volumes/SANDISK ELE/UserData/Projects/未命名文件夹/random-token-studio';
const ts=require(root+'/node_modules/typescript');
let source=fs.readFileSync(root+'/tests/e2e/material-detail.spec.ts','utf8').split("test('material list")[0].replace(/^import .*\n/gm,'');
source=`import {expect} from '${root}/node_modules/@playwright/test/index.mjs'\n`+source+'\nexport {mockApp,appData,openFixtureLibrary,SECTIONED_DETAIL};';
fs.writeFileSync('/tmp/shicai-pixel-20261001-root/fixture.mjs',ts.transpile(source,{target:ts.ScriptTarget.ESNext,module:ts.ModuleKind.ESNext}));
