import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { api } from '../../backends/worker/src/api';
import type { Env } from '../../backends/worker/src/types';
import { AiStore } from '../../backends/worker/src/lib/ai/store';
import { getDB } from '../../backends/worker/src/lib/db/factory';
import { runAiTick } from '../../backends/worker/src/lib/ai/runtime';
import { ExternalRequestBudget } from '../../backends/worker/src/lib/http/request-budget';
import { beginAnalyticsBatch } from '../../backends/worker/src/lib/analytics-engine';

export async function aiChecksApiScenario(env: Env) {
  const fixture = JSON.parse(readFileSync('test/ai/fixtures/checks.json', 'utf8'));
  const originalFetch = globalThis.fetch, originalWriter = env.UPTIME, originalSQL = env.ANALYTICS_SQL;
  const db = getDB(env), store = new AiStore(db), created: string[] = [], writes: any[] = [];
  const request = async (method: string, path: string, input?: unknown, status = 200) => {
    const response = await api.fetch(new Request('https://fixture.test' + path, { method, headers: { authorization: `Bearer ${env.ADMIN_TOKEN}`, 'content-type': 'application/json' }, body: input === undefined ? undefined : JSON.stringify(input) }), env, { waitUntil() {} } as ExecutionContext);
    const body = await response.text(); assert.equal(response.status, status, body);
    assert.doesNotMatch(body, /fixture-check-api-key|private-upstream|private-check-header/);
    if (path.includes('/public/')) assert.doesNotMatch(body, /PricePerMillion|costEstimate|monthlyCostUsd|jsonSchema|parameters|prompt|baseUrl|headers|apiKey/);
    return JSON.parse(body);
  };
  env.UPTIME = { writeDataPoint(value: unknown) { writes.push(value); } } as AnalyticsEngineDataset;
  env.ANALYTICS_SQL = { async query(input: { query: string }) {
    assert.match(input.query, /argMax\(blob6,timestamp\) AS performance/);
    return { data: writes.map(p => ({ checkedAt:p.doubles[3],outcome:p.blobs[0],latencyMs:p.doubles[0],statusCode:p.doubles[2],revision:p.blobs[3],channelRevision:p.blobs[4],performance:p.blobs[5],runId:p.blobs[1],sample_interval:1 })) };
  } } as AnalyticsSQLBinding;
  try {
    const channels = new Map<string, any>();
    for (const protocol of ['openai','openai_responses','anthropic','gemini']) {
      const channel = (await request('POST','/api/admin/ai/channels',{name:`Checks ${protocol}`,protocol,baseUrl:'https://provider.example/v1',apiKey:'fixture-check-api-key',headers:{'x-check':'private-check-header'}},201)).channel;
      channels.set(protocol,channel); created.push(channel.id);
    }
    for (const row of fixture.validation) {
      const result = await request('POST','/api/admin/ai/models',{channelId:channels.get(row.protocol).id,name:row.name,modelId:row.name,request:row.request},400);
      assert.equal(result.error,row.error,row.name);
    }
    for (const price of [-1,1000001,'2',true]) assert.equal((await request('POST','/api/admin/ai/models',{channelId:channels.get('openai').id,name:'bad-price',modelId:'bad-price',inputPricePerMillion:price},400)).error,'invalid_ai_pricing');
    for (const protocol of channels.keys()) {
      const channel=channels.get(protocol), row=fixture.streams.find((v:any)=>v.name===`${protocol}-chat-complete`);
      let model=(await request('POST','/api/admin/ai/models',{channelId:channel.id,name:'Stream',modelId:'stream',isPublic:true,request:row.request,inputPricePerMillion:2,outputPricePerMillion:4},201)).model;
      const path=`/api/admin/ai/models/${model.id}`;
      assert.equal(model.costEstimate.basis,'estimated'); assert.equal(model.live.stream,true); assert.equal(model.live.ttftMs,null);
      globalThis.fetch=async()=>{
        let index=0;
        return new Response(new ReadableStream({async pull(controller){ if(index===row.events.length){controller.close();return;} await new Promise(resolve=>setTimeout(resolve,2)); const e=row.events[index++];controller.enqueue(new TextEncoder().encode(`event: ${e.event}\ndata: ${typeof e.data==='string'?e.data:JSON.stringify(e.data)}\n\n`)); }}),{headers:{'content-type':'text/event-stream'}});
      };
      const manual=(await request('POST',path+'/check',{revision:model.revision,channelRevision:channel.revision,confirmPaid:true})).result;
      assert.equal(manual.outcome,'ok');assert.ok(manual.ttftMs>=0);assert.ok(manual.tps>0);assert.equal(manual.inputTokens,12);assert.equal(manual.outputTokens,8);
      assert.equal((await store.model(model.id)).live.total,0);
      const now=Math.floor(Date.now()/1000),owner=crypto.randomUUID();
      await db.execute(store.sql('UPDATE cron_tick_lease SET owner=?,lease_until=? WHERE id=1'),[owner,now+120]);
      writes.length=0;beginAnalyticsBatch(env);
      await runAiTick(env,now,owner,async()=>{},new ExternalRequestBudget(),{ids:new Set([model.id])});
      model=(await request('GET',path)).model;
      assert.equal(model.live.outcome,'ok'); assert.equal(model.live.stream,true);assert.ok(model.live.ttftMs>=0);assert.ok(model.live.tps>0);
      assert.equal(model.recent.length,1);assert.equal(model.recent[0].outputTokens,8);assert.equal(model.costEstimate.basis,'measured');assert.ok(Math.abs(model.costEstimate.monthlyCostUsd-0.48384)<1e-10);
      const history=await request('GET',path+'/history');assert.equal(history.points.length,1);assert.equal(history.points[0].ttftMs,model.live.ttftMs);assert.equal(history.points[0].tps,model.live.tps);assert.equal(history.points[0].stream,true);
      await request('GET',`/api/public/ai/models/${model.id}`);await request('GET',`/api/public/ai/models/${model.id}/history`);await request('GET','/api/public/ai/models');
      const revision=model.live.revision;
      model=(await request('PUT',path,{...model,inputPricePerMillion:3})).model;assert.equal(model.live.revision,revision);assert.equal(model.costEstimate.inputSampleCount,1);
      const {inputPricePerMillion:_,outputPricePerMillion:__,...omitted}=model;
      model=(await request('PUT',path,omitted)).model;assert.equal(model.inputPricePerMillion,3);assert.equal(model.outputPricePerMillion,4);
      model=(await request('PUT',path,{...model,inputPricePerMillion:null})).model;assert.equal(model.costEstimate.monthlyCostUsd,null);
      model=(await request('PUT',path,{...model,request:{...row.request,stream:false}})).model;assert.notEqual(model.live.revision,revision);assert.equal(model.recent.length,0);assert.equal(model.live.ttftMs,null);
      for(const type of ['tool_calling','json_schema',...['openai','gemini'].includes(protocol)?['embeddings']:[]]) {
        const sample=fixture.responses.find((v:any)=>v.protocol===protocol&&v.request.checkType===type&&v.outcome==='ok');
        model=(await request('PUT',path,{...model,request:sample.request})).model;
        globalThis.fetch=async()=>Response.json(sample.body);
        assert.equal((await request('POST',path+'/check',{revision:model.revision,channelRevision:channel.revision,confirmPaid:true})).result.outcome,'ok');
      }
      if(['openai','gemini'].includes(protocol)) {
        assert.equal((await request('PUT',`/api/admin/ai/channels/${channel.id}`,{...channel,protocol:'anthropic'},400)).error,'unsupported_ai_check');
        assert.equal((await request('PUT',path,{...model,channelId:channels.get('anthropic').id},400)).error,'unsupported_ai_check');
      }
      await request('DELETE',path,{revision:model.revision});
    }
    console.log(`PASS AI ${db.type} checks API/runtime: validation, manual, scheduled, history, pricing, redaction and revision changes`);
  } finally {
    globalThis.fetch=originalFetch;env.UPTIME=originalWriter;env.ANALYTICS_SQL=originalSQL;
    for(const id of created){const c=await store.channel(id);await store.remove('channels',id,c.revision);}
  }
}
