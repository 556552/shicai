import {webkit} from '/Volumes/SANDISK ELE/UserData/Projects/未命名文件夹/random-token-studio/node_modules/playwright/index.mjs';
import {expect} from '/Volumes/SANDISK ELE/UserData/Projects/未命名文件夹/random-token-studio/node_modules/@playwright/test/index.mjs';
import {mockApp,openFixtureLibrary} from './fixture.mjs';
import fs from 'node:fs/promises';
const browser=await webkit.launch(),result=[];
for(const theme of ['light','dark'])for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
 const context=await browser.newContext({baseURL:'http://127.0.0.1:47223',viewport,deviceScaleFactor:2,hasTouch:viewport.width<600,isMobile:viewport.width<600,colorScheme:theme,serviceWorkers:'block',reducedMotion:'reduce'});
 const page=await context.newPage();
 const source=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=1600;c.height=1000;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,1600,1000);x.fillStyle='#162b41';x.font='36px sans-serif';x.fillText('图片清晰度测试 / 1600 × 1000 source',60,80);x.font='22px sans-serif';for(let i=0;i<12;i++){x.fillText('中文正文与编号 ABC 0123456789 — 精细笔画',60,160+i*56);x.lineWidth=i%2?1:2;x.beginPath();x.moveTo(800,150+i*56);x.lineTo(1500,150+i*56);x.stroke();}return c.toDataURL('image/png')});
 await mockApp(page,{theme,imageDataUrl:source}); await page.goto('/'); await openFixtureLibrary(page); await page.locator('.material-display-button').nth(1).click();
 const dialog=page.locator('.material-detail-dialog'); const im=dialog.locator('.media-result-image-button').first();
 await page.screenshot({path:`/tmp/shicai-pixel-20261001-root/image-before-${viewport.width}-${theme}.png`}); await im.click(); const overlay=page.getByRole('dialog',{name:'图片预览',exact:true});await expect(overlay).toBeVisible();
 result.push({theme,viewport,...await overlay.locator('.image-viewer-stage img').evaluate(im=>({naturalWidth:im.naturalWidth,naturalHeight:im.naturalHeight,rect:im.getBoundingClientRect().toJSON(),filter:getComputedStyle(im).filter,buttons:[...document.querySelectorAll('.image-viewer-collapsed-actions button')].map(b=>({label:b.getAttribute('aria-label'),color:getComputedStyle(b).color,background:getComputedStyle(b).backgroundColor,rect:b.getBoundingClientRect().toJSON()}))}))});
 await page.screenshot({path:`/tmp/shicai-pixel-20261001-root/image-${viewport.width}-${theme}.png`}); await overlay.getByRole('button',{name:'显示工具栏',exact:true}).click(); await page.screenshot({path:`/tmp/shicai-pixel-20261001-root/image-info-${viewport.width}-${theme}.png`});
 await context.close();
}
await browser.close();await fs.writeFile('/tmp/shicai-pixel-20261001-root/images.json',JSON.stringify(result,null,2));
