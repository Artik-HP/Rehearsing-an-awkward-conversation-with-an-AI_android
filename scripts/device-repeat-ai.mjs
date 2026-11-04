import 'dotenv/config';
import {execFileSync} from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import {fileURLToPath} from 'node:url';
const serial=process.env.ANDROID_SERIAL;
if(!serial||!process.env.OPENROUTER_API_KEY)throw new Error('Select the device and configure the authorized local key.');
const adb=fileURLToPath(new URL('../.tools/android-sdk/platform-tools/adb.exe',import.meta.url));
const shell=(...args)=>execFileSync(adb,['-s',serial,...args],{encoding:'utf8',timeout:15000,stdio:['ignore','pipe','pipe']}).trim();
shell('shell','am','start','-W','-n','com.artik.rehearsal/.MainActivity');
const pid=shell('shell','pidof','com.artik.rehearsal').split(' ')[0];
shell('forward','tcp:9223',`localabstract:webview_devtools_remote_${pid}`);
let browser;
for(let attempt=0;attempt<10;attempt++){try{browser=await chromium.connectOverCDP('http://127.0.0.1:9223',{timeout:1500});break;}catch(error){if(attempt===9)throw error;await new Promise(resolve=>setTimeout(resolve,500));}}
const page=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().startsWith('https://localhost'));
if(!page)throw new Error('Application WebView is unavailable.');
page.setDefaultTimeout(15000);
const counts=()=>page.evaluate(()=>new Promise((resolve,reject)=>{
  const opening=indexedDB.open('rehearsal-local',1);
  opening.onerror=()=>reject(new Error('Cannot inspect application database'));
  opening.onsuccess=()=>{const db=opening.result;const tx=db.transaction(['attempts','recordings'],'readonly');const result={};for(const store of ['attempts','recordings']){const req=tx.objectStore(store).count();req.onsuccess=()=>{result[store]=req.result;};}tx.oncomplete=()=>{db.close();resolve(result);};tx.onerror=()=>{db.close();reject(new Error('Cannot count records'));};};
}));
const result={date:new Date().toISOString(),model:'openai/gpt-6.1-sol'};
try{
  await page.goto('https://localhost/#settings');
  result.before=await counts();
  await page.getByLabel('Личный API-ключ',{exact:true}).fill(process.env.OPENROUTER_API_KEY);
  await page.getByRole('button',{name:'Подключить ключ',exact:true}).click();
  await expect(page.getByRole('status')).toContainText('Keystore');
  await page.getByLabel('Идентификатор модели',{exact:false}).fill(result.model);
  await page.goto('https://localhost/');await page.getByRole('button',{name:'Начать репетицию',exact:true}).click();
  await page.getByLabel('Формат',{exact:true}).selectOption('ai');
  await page.getByLabel('Согласен отправлять текст этой репетиции').check();
  await page.getByLabel('Своя реплика').fill('Я понимаю, что тебе нужна помощь. Но я не смогу согласиться в эти выходные.');
  await page.getByRole('button',{name:'Отправить реплику',exact:true}).click();
  await expect(page.locator('.message.assistant')).toHaveCount(1,{timeout:65000});
  result.reply=await page.locator('.message.assistant').innerText();
  result.costLabel=await page.getByText('Учтённая стоимость:',{exact:false}).innerText();
  // The temporary dialogue is never completed/saved; navigation discards it without clearing user stores.
  await page.goto('https://localhost/');
  result.after=await counts();
  if(JSON.stringify(result.before)!==JSON.stringify(result.after))throw new Error('Stored record counts changed during the test.');
  result.configured=(await page.evaluate(()=>window.Capacitor.Plugins.RehearsalNative.keyStatus())).configured;
  result.selectedModel=await page.evaluate(()=>JSON.parse(localStorage.getItem('rehearsal-settings')).model);
  result.testDialogueDiscarded=true;result.userDataPreserved=true;result.status='PASS';
}catch(error){result.error=error.message;throw error;}
finally{await writeFile('artifacts/android/device-repeat-ai.json',JSON.stringify(result,null,2));await browser.close();try{shell('forward','--remove','tcp:9223');}catch{}}
console.log(JSON.stringify(result));
