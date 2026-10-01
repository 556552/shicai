import {webkit} from '/Volumes/SANDISK ELE/UserData/Projects/未命名文件夹/random-token-studio/node_modules/playwright/index.mjs';import {openApp,appData} from './fixture.mjs';import fs from 'node:fs';const dir='/tmp/shicai-pixel-20261001-mobile';const b=await webkit.launch();const logs=[];
for(const v of [{name:'small-dark',w:320,h:568,theme:'dark'},{name:'landscape-dark',w:667,h:375,theme:'dark'},{name:'phone-light',w:390,h:844,theme:'light'},{name:'ipad-light',w:820,h:1180,theme:'light'}]){
 const c=await b.newContext({viewport:{width:v.w,height:v.h},deviceScaleFactor:2,isMobile:true,hasTouch:true,colorScheme:v.theme,reducedMotion:'reduce',serviceWorkers:'block',baseURL:'http://127.0.0.1:47222'});const p=await c.newPage();const data=appData();data.settings.theme=v.theme;await openApp(p,data);await p.waitForTimeout(400);
 if(await p.locator('.mobile-nav').isVisible()){await p.locator('.mobile-nav').getByRole('button',{name:'更多',exact:true}).click();await p.locator('.mobile-more-sheet').getByRole('button',{name:/设置/}).click();}else await p.getByLabel('打开设置',{exact:true}).click();
 const d=p.getByRole('dialog',{name:'系统设置'});await d.waitFor();await p.waitForTimeout(300);
 await p.screenshot({path:`${dir}/${v.name}-settings.png`});
 logs.push({v,stage:'settings',geometry:await d.evaluate(root=>[...root.querySelectorAll('button,input,select')].filter(e=>e.getBoundingClientRect().height&&e.getBoundingClientRect().bottom>0&&e.getBoundingClientRect().top<innerHeight).map(e=>({text:e.getAttribute('aria-label')||e.textContent.trim().slice(0,40),box:e.getBoundingClientRect().toJSON(),font:getComputedStyle(e).fontSize})))});
 await d.getByRole('radio',{name:'个性化',exact:true}).click();await p.waitForTimeout(300);await p.screenshot({path:`${dir}/${v.name}-personalization.png`});
 await d.getByRole('radio',{name:'高级',exact:true}).click();await p.waitForTimeout(200);await p.screenshot({path:`${dir}/${v.name}-settings-advanced.png`});
 fs.writeFileSync(`${dir}/settings.json`,JSON.stringify(logs,null,2));await c.close();
}await b.close();
