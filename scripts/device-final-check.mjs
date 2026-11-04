import 'dotenv/config';
import {execFileSync} from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import {fileURLToPath} from 'node:url';
const adb=fileURLToPath(new URL('../.tools/android-sdk/platform-tools/adb.exe',import.meta.url));
const serial=process.env.ANDROID_SERIAL;
if(!serial)throw new Error('Set ANDROID_SERIAL to the selected Samsung.');
const shell=(...args)=>execFileSync(adb,['-s',serial,...args],{encoding:'utf8',timeout:15000,stdio:['ignore','pipe','pipe']}).trim();
const pid=shell('shell','pidof','com.artik.rehearsal').split(' ')[0];
shell('forward','tcp:9223',`localabstract:webview_devtools_remote_${pid}`);
let browser;
for(let attempt=0;attempt<10;attempt++){try{browser=await chromium.connectOverCDP('http://127.0.0.1:9223',{timeout:1500});break;}catch(error){if(attempt===9)throw error;await new Promise(resolve=>setTimeout(resolve,500));}}
const page=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().startsWith('https://localhost'));
const result={date:new Date().toISOString()};
try{
  await page.goto('https://localhost/');
  await expect(page.getByRole('heading',{name:/Неудобный разговор/})).toBeVisible();
  result.keyPersistsAfterProcessRestart=(await page.evaluate(()=>window.Capacitor.Plugins.RehearsalNative.keyStatus())).configured;
  if(!result.keyPersistsAfterProcessRestart)throw new Error('Key missing after restart');
  result.model=await page.evaluate(()=>JSON.parse(localStorage.getItem('rehearsal-settings')).model);
  result.secretInLocalStorage=await page.evaluate(secret=>Object.values(localStorage).some(value=>value.includes(secret)),process.env.OPENROUTER_API_KEY);
  if(result.secretInLocalStorage)throw new Error('Secret persisted in plain browser settings');
  await page.goto('https://localhost/#history');
  await expect(page.getByText('Здесь начнётся ваша история',{exact:true})).toBeVisible();result.testHistoryRemoved=true;
  await page.goto('https://localhost/#recordings');await expect(page.locator('audio')).toHaveCount(0);result.testAudioRemoved=true;
  await page.goto('https://localhost/');await expect(page.getByText('разработчик Artik_HP',{exact:true})).toBeVisible();result.developerCreditVisible=true;
  await writeFile('artifacts/android/samsung-home.png',execFileSync(adb,['-s',serial,'exec-out','screencap','-p'],{timeout:10000}));
  const logs=shell('logcat','-d','--pid='+pid,'-t','500');
  result.secretInAppLog=!!process.env.OPENROUTER_API_KEY&&logs.includes(process.env.OPENROUTER_API_KEY);
  if(result.secretInAppLog)throw new Error('Secret found in application log');
  result.status='PASS';
}finally{await writeFile('artifacts/android/device-final-check.json',JSON.stringify(result,null,2));await browser.close();try{shell('forward','--remove','tcp:9223');}catch{}}
console.log(JSON.stringify(result));
