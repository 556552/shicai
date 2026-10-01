import { webkit } from '/Volumes/SANDISK ELE/UserData/Projects/未命名文件夹/random-token-studio/node_modules/playwright/index.mjs';
import { openApp, appData } from './fixture.mjs';
import { tinyPdfBuffer } from './pdf.mjs';
import fs from 'node:fs';
const dir='/tmp/shicai-pixel-20261001-mobile';
const browser=await webkit.launch();const logs=[];
for(const variant of [{name:'ipad',w:820,h:1180,dpr:2},{name:'small',w:320,h:568,dpr:2}]){
 const ctx=await browser.newContext({viewport:{width:variant.w,height:variant.h},deviceScaleFactor:variant.dpr,isMobile:true,hasTouch:true,colorScheme:'light',reducedMotion:'reduce',baseURL:'http://127.0.0.1:47222',serviceWorkers:'block'});const p=await ctx.newPage();const data=appData();data.settings.theme='light';await openApp(p,data);await p.waitForTimeout(1500);await p.screenshot({path:`${dir}/${variant.name}-steady-generator.png`});
 if(await p.locator('.mobile-nav').isVisible())await p.locator('[data-mobile-tab-value="materials"]').click();else await p.locator('[data-workspace-module="materials"]').click();
 await p.locator('[data-import-tasks-trigger]').click();
 await p.screenshot({path:`${dir}/${variant.name}-import-steady.png`});
 await p.locator('.import-tasks-sheet').getByRole('button',{name:/导入文档|新建导入/}).click();const dialog=p.getByRole('dialog',{name:/文档导入拆分/});
 const chooser=p.waitForEvent('filechooser');await dialog.getByRole('button',{name:/选择文档/}).first().click();await(await chooser).setFiles({name:'mobile-visual.pdf',mimeType:'application/pdf',buffer:tinyPdfBuffer('Crisp PDF page',2,600)});
 await dialog.locator('.pdf-source-tab').first().waitFor({timeout:20000});await p.waitForTimeout(900);await dialog.getByRole('button',{name:'全屏编辑',exact:true}).click();await p.waitForTimeout(200);
 async function measure(stage){const data=await p.evaluate(()=>{
 const selectors=['.document-import-dialog','.document-import-body','.document-pdf-workbench','.pdf-dual-editor','.pdf-source-pane','.pdf-crop-stage','.pdf-crop-frame','.pdf-crop-frame img','.pdf-source-tab .native-icon-action','.pdf-zoom-presets .native-action-button'];
 const boxes=Object.fromEntries(selectors.map(s=>{const e=document.querySelector(s),r=e?.getBoundingClientRect(),style=e&&getComputedStyle(e);return[s,{box:r?.toJSON(),grid:style?.gridTemplateRows,height:style?.height,overflow:style?.overflow,natural:e instanceof HTMLImageElement?[e.naturalWidth,e.naturalHeight]:undefined,pseudoBefore:e?{content:getComputedStyle(e,'::before').content,inset:getComputedStyle(e,'::before').inset}:undefined}]}));
 const controls=['.pdf-source-tab .native-icon-action','.pdf-zoom-presets .native-action-button'];
 const hits=controls.map(s=>{const e=document.querySelector(s),r=e.getBoundingClientRect();const pts=[];for(let dy=-10;dy<=r.height+10;dy++){const hit=document.elementFromPoint(r.x+r.width/2,r.y+dy);if(hit===e||e.contains(hit))pts.push(dy)}return{s,firstHit:Math.min(...pts),lastHit:Math.max(...pts),actualHitHeight:Math.max(...pts)-Math.min(...pts)+1,boxHeight:r.height};});
 return{innerHeight,innerWidth,dpr:devicePixelRatio,boxes,hits};});logs.push({variant:variant.name,stage,...data});fs.writeFileSync(`${dir}/followup.json`,JSON.stringify(logs,null,2));console.log(variant.name,stage,JSON.stringify(data));await p.screenshot({path:`${dir}/${variant.name}-${stage}.png`});}
 await measure('pdf-default');
 await dialog.getByRole('button',{name:'适宽',exact:true}).click();await p.waitForTimeout(200);await measure('pdf-fit');
 await ctx.close();
}await browser.close();
