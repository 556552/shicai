import {chromium,webkit} from '/Volumes/SANDISK ELE/UserData/Projects/未命名文件夹/random-token-studio/node_modules/playwright/index.mjs';
import AxeBuilder from '/Volumes/SANDISK ELE/UserData/Projects/未命名文件夹/random-token-studio/node_modules/@axe-core/playwright/dist/index.mjs';
import fs from 'node:fs/promises';import {openApp,appData} from './fixture.mjs';
const out='/tmp/shicai-pixel-20261001-desktop';const results=[];
for(const engine of ['chromium','webkit']){
 const browser=await ({chromium,webkit}[engine]).launch({headless:true});
 for(const theme of ['light','dark']){
 const context=await browser.newContext({baseURL:'http://127.0.0.1:47221',viewport:{width:1440,height:900},deviceScaleFactor:2,colorScheme:theme,reducedMotion:'reduce',serviceWorkers:'block'});const page=await context.newPage();page.setDefaultTimeout(8000);await openApp(page);
 const snap=async name=>{await page.mouse.move(1420,880);await page.waitForTimeout(250);await page.screenshot({path:`${out}/${engine}-surface-${theme}-${name}.png`});const axe=await new AxeBuilder({page}).withRules(['color-contrast']).analyze();results.push({engine,theme,name,violations:axe.violations,incomplete:axe.incomplete});await fs.writeFile(`${out}/surfaces.json`,JSON.stringify(results,null,2));console.log(engine,theme,name,axe.violations.length)};
 try{
 await page.getByLabel('打开设置',{exact:true}).click();await snap('settings-base');
 await page.getByRole('dialog',{name:'系统设置'}).getByRole('radio',{name:'高级'}).click();await snap('settings-advanced');
 await page.getByRole('dialog',{name:'系统设置'}).getByRole('radio',{name:'个性化'}).click();await snap('settings-personal');
 await page.keyboard.press('Escape');await page.locator('[data-workspace-module="materials"]').click();await page.locator('[data-material-group-id="1"] .material-library-card-main').click();await snap('material-library');
 await page.locator('.material-library-dialog .material-display-button').first().click();await snap('material-detail');
 await page.locator('.material-detail-dialog').getByRole('button',{name:'编辑',exact:true}).click();await snap('material-editor');
 }catch(e){results.push({engine,theme,error:String(e)});console.log(String(e));}
 await context.close();
 }
 await browser.close();
}
await fs.writeFile(`${out}/surfaces.json`,JSON.stringify(results,null,2));
