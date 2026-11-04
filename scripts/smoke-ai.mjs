import { mkdir, writeFile } from 'node:fs/promises';
const configuration=await (await fetch('http://127.0.0.1:3001/api/config')).json();
const output=[];
const modes=process.argv.slice(2);
for(const mode of (modes.length?modes:['dialogue','coach','alternatives'])){
  const response=await fetch('http://127.0.0.1:3001/api/ai',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode,consent:true,difficulty:'medium',style:'supportive',situation:'Синтетический тест: знакомый просит помочь в выходной, а пользователь хочет отдохнуть.',goal:'Вежливо отказать и сохранить границу.',messages:[{role:'user',content:mode==='coach'?'Извини, я не смогу помочь. Я решил отдохнуть в выходной. Оцени эту формулировку.':'Спасибо, что обратился ко мне, но я не смогу помочь в эти выходные.'}],sessionId:crypto.randomUUID()}),signal:AbortSignal.timeout(60000)});
  const result=await response.json();output.push({mode,status:response.status,...result});
  console.log(JSON.stringify({mode,status:response.status,model:result.model,chargedCost:result.chargedCost,estimatedCost:result.estimatedCost,error:result.error}));
}
await mkdir('artifacts',{recursive:true});
await writeFile(modes.length?'artifacts/live-ai-recheck.json':'artifacts/live-ai-smoke.json',JSON.stringify({date:new Date().toISOString(),configuredModel:configuration.model,syntheticDataOnly:true,results:output,totalReportedCost:output.reduce((n,r)=>n+(r.chargedCost??r.estimatedCost??0),0)},null,2));
if(output.some(r=>r.status!==200||!r.text?.trim()))process.exitCode=1;
