import {webkit} from '/Volumes/SANDISK ELE/UserData/Projects/未命名文件夹/random-token-studio/node_modules/playwright/index.mjs';
import {expect} from '/Volumes/SANDISK ELE/UserData/Projects/未命名文件夹/random-token-studio/node_modules/@playwright/test/index.mjs';
import {mockApp,openFixtureLibrary,SECTIONED_DETAIL} from './fixture.mjs';
import fs from 'node:fs/promises';
const browser=await webkit.launch(), results=[];
for(const viewport of [{width:320,height:568},{width:390,height:844},{width:667,height:375}]){
 const context=await browser.newContext({baseURL:'http://127.0.0.1:47223',viewport,hasTouch:true,isMobile:true,deviceScaleFactor:2,serviceWorkers:'block',reducedMotion:'reduce'}); const page=await context.newPage();
 await mockApp(page); const state={status:'unread',progress:0,positionOffset:0,positionLabel:'',summary:'',reviewQuestions:[],insightsHash:null,lastReadAt:null,completedAt:null,updatedAt:null};
 await page.route('**/api/get_reading_workspace',r=>r.fulfill({json:{itemId:1,textLength:SECTIONED_DETAIL.length,insightsStale:false,state,annotations:[]}}));
 await page.route('**/api/load_material_relations',r=>r.fulfill({json:[]})); await page.route('**/api/save_reading_progress',r=>r.fulfill({json:{state}}));
 await page.goto('/'); await openFixtureLibrary(page); await page.locator('.material-display-button').first().tap(); const dialog=page.locator('.material-detail-dialog');
 await dialog.getByRole('radio',{name:'阅读',exact:true}).tap(); const reader=dialog.locator('.reading-document'); await expect(reader).toBeVisible(); await dialog.getByTitle('只留正文，其余界面退场').tap();
 await reader.evaluate(e=>{const t=document.createTreeWalker(e,NodeFilter.SHOW_TEXT).nextNode();const r=document.createRange();r.setStart(t,0);r.setEnd(t,200);window.getSelection().removeAllRanges();window.getSelection().addRange(r);document.dispatchEvent(new Event('selectionchange'));});
 await expect(dialog.getByRole('toolbar',{name:'选中文本操作'})).toBeVisible();
 const alert=page.getByRole('alert').filter({hasText:'服务请求失败'}); if(await alert.isVisible()) {await alert.getByRole('button',{name:'关闭',exact:true}).tap(); await expect(alert).toBeHidden();}
 results.push({viewport,document:await reader.boundingBox(),controls:await dialog.getByRole('toolbar',{name:'选中文本操作'}).evaluate(e=>[...e.querySelectorAll('button,input')].map(b=>({label:b.textContent||b.getAttribute('aria-label'),rect:b.getBoundingClientRect().toJSON()})))});
 await page.screenshot({path:`/tmp/shicai-pixel-20261001-root/reading-fixed-${viewport.width}.png`}); await context.close();
}
await browser.close(); await fs.writeFile('/tmp/shicai-pixel-20261001-root/reading-fixed.json',JSON.stringify(results,null,2));
