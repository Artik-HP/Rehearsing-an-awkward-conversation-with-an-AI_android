// Synthetic private checks in the installed app. Does not save attempts, notes, recordings or keys.
import {execFileSync} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium,expect} from '@playwright/test';
const serial=process.env.ANDROID_SERIAL;
if(!serial)throw new Error('ANDROID_SERIAL required');
const adb=fileURLToPath(new URL('../.tools/android-sdk/platform-tools/adb.exe',import.meta.url));
const sh=(...args)=>execFileSync(adb,['-s',serial,...args],{encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']}).trim();
const port='tcp:9235';
let browser,page;
async function attach(){
 sh('shell','am','start','-W','-n','com.artik.rehearsal/.MainActivity');
 const pid=sh('shell','pidof','com.artik.rehearsal').split(' ')[0];
 sh('forward',port,`localabstract:webview_devtools_remote_${pid}`);
 for(let retry=0;retry<10;retry++){try{browser=await chromium.connectOverCDP('http://127.0.0.1:9235',{timeout:1500});page=browser.contexts().flatMap(context=>context.pages()).find(value=>value.url().startsWith('https://localhost'));if(page){page.setDefaultTimeout(15000);await page.locator('h1').waitFor();return;}}catch{}await browser?.close().catch(()=>{});await new Promise(resolve=>setTimeout(resolve,500));}
 throw new Error('Application WebView unavailable');
}
await mkdir('artifacts/upgrade-alpha2',{recursive:true});
await attach();
const settings=await page.evaluate(()=>localStorage.getItem('rehearsal-settings'));
await writeFile('artifacts/upgrade-alpha2/owner-settings-backup.json',JSON.stringify({settings}));
const report={date:new Date().toISOString(),version:sh('shell','dumpsys','package','com.artik.rehearsal').match(/versionName=(\S+)/)?.[1],syntheticOnly:true,steps:[]};
const pass=(name,details={})=>{report.steps.push({name,status:'PASS',...details});console.log(JSON.stringify({name,status:'PASS',...details}));};
try{
 await page.evaluate(()=>{const prefs=JSON.parse(localStorage.getItem('rehearsal-settings')??'{}');localStorage.setItem('rehearsal-settings',JSON.stringify({...prefs,privateMode:true,preferAI:false,trainingMode:'normal',hints:true,pauseBeforeReply:false,voiceReplies:false,handsFree:false,autoSend:false,scenarioMemoryEnabled:false,model:'anthropic/claude-haiku-5.5'}));});
 await page.reload();await page.goto('https://localhost/#home');
 await page.getByRole('button',{name:'Быстрая подготовка',exact:true}).click();
 await page.getByLabel('Время подготовки',{exact:true}).selectOption('2');
 await page.getByRole('button',{name:'Запустить таймер',exact:true}).click();
 await expect(page.getByRole('button',{name:'Пауза таймера',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Пауза таймера',exact:true}).click();
 await page.getByLabel('С кем разговор',{exact:true}).fill('Коллега');
 await page.getByLabel('Ситуация для подготовки',{exact:true}).fill('Коллега просит помочь с отчётом в мой свободный вечер.');
 await page.getByLabel('Наблюдаемый факт',{exact:true}).fill('меня просят поработать в свободный вечер');
 await page.getByLabel('Цель подготовки',{exact:true}).fill('отказать сегодня и предложить короткое уточнение завтра');
 await page.getByLabel('Моя граница',{exact:true}).fill('Сегодня не работаю над чужой задачей');
 await expect(page.getByRole('button',{name:'Сохранить план',exact:true})).toBeDisabled();
 await writeFile('artifacts/upgrade-alpha2/phone-preparation.png',execFileSync(adb,['-s',serial,'exec-out','screencap','-p'],{timeout:15000}));
 pass('preparation-timer-and-private-draft');
 await page.getByRole('button',{name:'Порепетировать по плану',exact:true}).click();
 await expect(page.locator('.context-card')).toContainText('Сегодня не работаю над чужой задачей');
 await expect(page.getByText('разработчик Artik_HP',{exact:true})).toBeVisible();
 await page.getByLabel('Формат',{exact:true}).selectOption('ai');
 await page.getByLabel('Согласен отправлять текст этой репетиции',{exact:true}).check();
 const previous=await page.locator('.message.assistant').count();
 await page.getByLabel('Своя реплика',{exact:true}).fill('Я понимаю, что отчёт срочный. Сегодня я не готов помогать, но завтра могу ответить на один конкретный вопрос.');
 const start=Date.now();await page.getByRole('button',{name:'Отправить реплику',exact:true}).click();
 await expect(page.locator('.message.assistant')).toHaveCount(previous+1,{timeout:80000});
 report.dialogueReply=await page.locator('.message.assistant').last().locator(':scope > span').last().innerText();
 pass('live-dialogue-from-prepared-plan',{ms:Date.now()-start,characters:report.dialogueReply.length});
 await page.getByRole('button',{name:'Завершить и посмотреть разбор',exact:true}).click();
 await expect(page.getByText('Приватный режим: текст не сохранён.',{exact:true})).toBeVisible();
 await page.getByLabel('Разрешаю передать текст этой попытки тренеру через OpenRouter',{exact:true}).check();
 const perspectiveStart=Date.now();await page.getByRole('button',{name:'Взгляд собеседника',exact:true}).click();
 await expect(page.locator('.perspective-view')).toBeVisible({timeout:80000});
 report.perspectiveText=await page.locator('.perspective-view').innerText();
 report.hypotheses=await page.locator('.perspective-hypothesis').count();
 if(!report.hypotheses)throw new Error('No grounded hypotheses returned by the real model');
 await page.getByLabel('Мой комментарий к разбору',{exact:true}).fill('У модели нет информации о моих личных планах на вечер.');
 await expect(page.getByRole('button',{name:'Сохранить мой комментарий',exact:true})).toBeDisabled();
 report.costLabel=await page.getByText('Учтённая стоимость:',{exact:false}).innerText();
 pass('live-perspective-evidence-and-private-disagreement',{ms:Date.now()-perspectiveStart,hypotheses:report.hypotheses});
 await writeFile('artifacts/upgrade-alpha2/phone-perspective.png',execFileSync(adb,['-s',serial,'exec-out','screencap','-p'],{timeout:15000}));
 await page.goto('https://localhost/#catalog');await page.getByLabel('Поиск сценариев').fill('Финансы 3.0');
 await expect(page.locator('.scenario-card')).toHaveCount(8);pass('eight-financial-v3-stories');
 report.status='PASS';
}catch(error){report.status='FAIL';report.error=error.message;report.uiError=(await page.locator('.error').allTextContents().catch(()=>[])).join(' ');throw error;}
finally{
 try{
  if(page.isClosed()){await browser.close().catch(()=>{});await attach();}
  await page.evaluate(value=>value===null?localStorage.removeItem('rehearsal-settings'):localStorage.setItem('rehearsal-settings',value),settings);
  await page.goto('https://localhost/#home');await page.reload();
  report.settingsRestored=(await page.evaluate(()=>localStorage.getItem('rehearsal-settings')))===settings;
 }catch(error){report.settingsRestored=false;report.restoreError=error.message;}
 await writeFile('artifacts/upgrade-alpha2/device-check.json',JSON.stringify(report,null,2));
 await browser?.close();try{sh('forward','--remove',port);}catch{}
 if(!report.settingsRestored)throw new Error('Owner settings need restoration from the local backup before completing the task.');
}
