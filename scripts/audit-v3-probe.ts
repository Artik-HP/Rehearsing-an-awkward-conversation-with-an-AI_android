import { mkdir, writeFile } from 'node:fs/promises';
import { createGateway } from '../shared/gateway';
import type { AIRequest } from '../shared/types';
const catalog={data:[{id:'audit/model',name:'Audit',context_length:128000,pricing:{prompt:'0.0000001',completion:'0.0000002'}}]};
const request=(mode:AIRequest['mode']='dialogue'):AIRequest=>({mode,consent:true,model:'audit/model',difficulty:'medium',style:'neutral',situation:'Синтетический разговор',goal:'Обсудить время встречи',messages:[{role:'user',content:'Давайте встретимся в пятницу.'}],sessionId:crypto.randomUUID()});
const output=[];
{
 let active=0,maxActive=0,release!:()=>void;
 const gate=new Promise<void>(resolve=>{release=resolve;});
 const fetcher:typeof fetch=async url=>{if(String(url).endsWith('/models'))return Response.json(catalog);active++;maxActive=Math.max(maxActive,active);await gate;active--;return Response.json({choices:[{message:{content:'{"reply":"Обсудим время.","newFacts":[]}'}}],usage:{cost:.0001}});};
 const gateway=createGateway({fetcher});
 const calls=Array.from({length:6},()=>gateway.complete(request(),'synthetic-key').then(()=>200,error=>error.status));
 await new Promise(resolve=>setTimeout(resolve,50));release();
 output.push({check:'concurrency-cap-two',expectedMaxActive:2,actualMaxActive:maxActive,statuses:await Promise.all(calls)});
}
{
 let calls=0;
 const fetcher:typeof fetch=async url=>String(url).endsWith('/models')?Response.json(catalog):++calls===1?Response.json({error:{code:503},choices:[{message:{content:'Частично созданный платный ответ'},finish_reason:'error'}],usage:{cost:.01}}):Response.json({choices:[{message:{content:'{"reply":"Ответ повторного вызова"}'}}],usage:{cost:.0001}});
 const gateway=createGateway({fetcher,sleep:async()=>{}});
 const status=await gateway.complete(request(),'synthetic-key').then(()=>200,error=>error.status);
 output.push({check:'partial-output-retry',expectedProviderCalls:1,actualProviderCalls:calls,status});
}
{
 const fetcher:typeof fetch=async url=>String(url).endsWith('/models')?Response.json(catalog):Response.json({choices:[{message:{content:'{"summary":"Незавершённый JSON'},finish_reason:'length'}],usage:{cost:.0001}});
 const gateway=createGateway({fetcher});
 const result=await gateway.complete(request('coach'),'synthetic-key').then(value=>({status:200,rawJsonShown:value.text.startsWith('{'),fallback:value.fallback}),error=>({status:error.status}));
 output.push({check:'truncated-coach',expectedStatus:502,...result});
}
await mkdir('artifacts/audit-v3',{recursive:true});
await writeFile('artifacts/audit-v3/after-probes.json',JSON.stringify({date:new Date().toISOString(),revision:'upgrade/rehearsal-v3-working-tree',syntheticOnly:true,checks:output},null,2));
console.log(JSON.stringify(output,null,2));
