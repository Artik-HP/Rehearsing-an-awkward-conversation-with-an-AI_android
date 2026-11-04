import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const adb=fileURLToPath(new URL('../.tools/android-sdk/platform-tools/adb.exe',import.meta.url));
const serial=process.env.ANDROID_SERIAL;
if(!serial)throw new Error('Set ANDROID_SERIAL to the explicitly selected device.');
const shell=(...args)=>execFileSync(adb,['-s',serial,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:15000}).trim();
const pid=shell('shell','pidof','com.artik.rehearsal').split(' ')[0];
if(!pid)throw new Error('Open the installed Rehearsal application first.');
shell('forward','tcp:9223',`localabstract:webview_devtools_remote_${pid}`);
let browser;for(let attempt=0;attempt<10;attempt++){try{browser=await chromium.connectOverCDP('http://127.0.0.1:9223',{timeout:1500});break;}catch(error){if(attempt===9)throw error;await new Promise(resolve=>setTimeout(resolve,500));}}
const page=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().startsWith('https://localhost'));
if(!page)throw new Error('Rehearsal WebView not found.');
page.setDefaultTimeout(15000);
const report={date:new Date().toISOString(),model:shell('shell','getprop','ro.product.model'),android:shell('shell','getprop','ro.build.version.release'),steps:[]};
await mkdir('artifacts/android',{recursive:true});
const capture=async(path)=>writeFile(path,execFileSync(adb,['-s',serial,'exec-out','screencap','-p'],{timeout:10000}));
const record=(step,details={})=>{report.steps.push({step,status:'PASS',...details});console.log(step+': PASS');};
try{
  await page.goto('https://localhost/');
  await expect(page.getByText('разработчик Artik_HP',{exact:true})).toBeVisible();
  await capture('artifacts/android/samsung-home.png');record('home-and-developer-credit',{viewport:await page.evaluate(()=>({width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth}))});
  if(process.argv.includes('--cloud-only')){const status=await page.evaluate(()=>window.Capacitor.Plugins.RehearsalNative.keyStatus());if(!status.configured)throw new Error('Key did not persist after update');record('keystore-persists-after-apk-update');}
  if(!process.argv.includes('--cloud-only')){
  await page.getByRole('button',{name:'Начать репетицию',exact:true}).click();
  await page.getByLabel('Реакция собеседника').selectOption('guilt');
  await page.getByRole('button',{name:'Извини, но я не смогу тебе помочь с этим.'}).click();
  await expect(page.getByText('Серьёзно? Я же тебе столько раз помогал.',{exact:false})).toBeVisible();
  await page.getByRole('button',{name:'Я ценю твою помощь. Но сейчас я не смогу согласиться.'}).click();
  await page.getByRole('button',{name:'Спасибо, что услышал меня. Надеюсь, ты найдёшь решение.'}).click();
  await expect(page.getByText('Результат сохранён на устройстве.')).toBeVisible();record('offline-dialogue-and-indexeddb');
  await page.getByRole('button',{name:'Начать запись',exact:true}).click();
  // The Android runtime permission dialog is handled on the phone or by a targeted UI action.
  await expect(page.getByText('Идёт запись · до 3 минут')).toBeVisible({timeout:60000});
  await new Promise(resolve=>setTimeout(resolve,2500));
  await page.getByRole('button',{name:'Остановить запись',exact:true}).click();
  await expect(page.locator('audio')).toHaveCount(1);
  const audio=await page.locator('audio').evaluate(async element=>{await element.play();const blob=await fetch(element.src).then(r=>r.blob());return {playing:!element.paused,bytes:blob.size,type:blob.type};});
  if(!audio.playing||audio.bytes<1000||!audio.type.includes('mp4'))throw new Error('Native audio verification failed');
  await page.locator('audio').evaluate(element=>element.pause());record('native-microphone-recording-and-playback',audio);
  await page.goto('https://localhost/#recordings');await expect(page.locator('audio')).toHaveCount(1);record('audio-persists-on-navigation');
  await page.getByRole('button',{name:'Удалить запись 1',exact:true}).click();await expect(page.locator('audio')).toHaveCount(0);record('native-recording-deletion');
  }
  await page.goto('https://localhost/#settings');
  if(process.argv.includes('--cloud')){
    if(!process.env.OPENROUTER_API_KEY)throw new Error('Configure local .env for the authorized synthetic cloud test.');
    await page.getByLabel('Личный API-ключ',{exact:true}).fill(process.env.OPENROUTER_API_KEY);
    await page.getByRole('button',{name:'Подключить ключ',exact:true}).click();
    await expect(page.getByRole('status')).toContainText('Keystore');record('android-keystore-save');
    await page.getByRole('button',{name:'Проверить подключение и модели',exact:true}).click();
    await expect(page.getByText('Каталог:',{exact:false})).toBeVisible({timeout:45000});
    await page.getByLabel('Идентификатор модели',{exact:false}).fill('openai/gpt-6.1-sol');record('native-https-model-catalog');
    await page.goto('https://localhost/');await page.getByRole('button',{name:'Начать репетицию',exact:true}).click();
    await page.getByLabel('Формат',{exact:true}).selectOption('ai');
    await page.getByLabel('Согласен отправлять текст этой репетиции').check();
    await page.getByLabel('Своя реплика').fill('Спасибо за просьбу, но я не смогу помочь в эти выходные.');
    await page.getByRole('button',{name:'Отправить реплику',exact:true}).click();
    await expect(page.locator('.message.assistant')).toHaveCount(1,{timeout:65000});
    const reply=await page.locator('.message.assistant').innerText();
    record('native-live-openrouter-dialogue',{replyCharacters:reply.length,costLabel:await page.getByText('Учтённая стоимость:',{exact:false}).innerText()});
  }
  await page.goto('https://localhost/#settings');
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Удалить все локальные данные',exact:true}).click();
  await expect(page.getByRole('status')).toContainText('удалены');record('full-local-data-and-key-deletion');
  if(process.argv.includes('--cloud')){
    await page.getByLabel('Личный API-ключ',{exact:true}).fill(process.env.OPENROUTER_API_KEY);
    await page.getByRole('button',{name:'Подключить ключ',exact:true}).click();
    await expect(page.getByRole('status')).toContainText('Keystore');
    await page.getByLabel('Идентификатор модели',{exact:false}).fill('openai/gpt-6.1-sol');record('configured-for-owner-after-test-cleanup');
  }
  await page.goto('https://localhost/');await capture('artifacts/android/samsung-home.png');
}catch(error){report.error=error.message;await capture('artifacts/android/device-error.png').catch(()=>{});throw error;}
finally{await writeFile(process.argv.includes('--cloud-only')?'artifacts/android/device-network-recheck.json':'artifacts/android/device-smoke.json',JSON.stringify(report,null,2));await browser.close();try{shell('forward','--remove','tcp:9223');}catch{}} 
