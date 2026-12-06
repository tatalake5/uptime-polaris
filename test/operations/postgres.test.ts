import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { api } from '../../backends/worker/src/api';
import { withDBScope } from '../../backends/worker/src/lib/db/factory';
import { writeSettings } from '../../backends/worker/src/lib/settings/store';
import type { Env } from '../../backends/worker/src/types';
import type { DBAdapter } from '../../backends/worker/src/lib/db/adapter';

export async function testPostgresOperations(db: DBAdapter, url: string) {
  const token = 'operations-admin-token';
  const env = { DATABASE_TYPE:'postgres', DATABASE_URL:url, ADMIN_TOKEN:token } as unknown as Env;
  await withDBScope(env, scoped => writeSettings(scoped, { 'security.allowAgentCommands': true }));
  const raw = (path:string,method='GET',input?:unknown,auth:string|null=token,headers:Record<string,string>={}) => api.fetch(new Request('https://status.example'+path,{method,headers:{'content-type':'application/json',...(auth?{authorization:'Bearer '+auth}:{}),...headers},body:input===undefined?undefined:JSON.stringify(input)}),env,{waitUntil(){}} as unknown as ExecutionContext);
  const request = async (path:string,method='GET',input?:unknown,status=200,auth:string|null=token) => {const res=await raw(path,method,input,auth);const text=await res.text();assert.equal(res.status,status,`${path}: ${text}`);return JSON.parse(text);};
  const ids:string[]=[];
  try {
    await db.execute('DELETE FROM incidents');
    await request('/metrics','GET',undefined,404,null);
    const settings=await request('/api/admin/settings','PUT',{'metrics.enabled':true,'metrics.token':'operations-read-token'});
    assert.equal(settings.values['metrics.token'],'');
    await request('/metrics','GET',undefined,401,null);
    const created=await request('/api/admin/incidents','POST',{title:'PG outage',message:'Investigating <&>',is_public:true,status:'resolved'},201);ids.push(created.incident.id);
    assert.equal(created.incident.updates.length,1);assert.equal(typeof created.incident.created_at,'number');assert.ok(created.incident.resolved_at);
    const path='/api/admin/incidents/'+created.incident.id;
    const initial=await raw('/api/public/feed.rss','GET',undefined,null);const etag=initial.headers.get('etag');
    const updated=(await request(path+'/updates','POST',{status:'monitoring',message:'Recovered'},201)).incident;
    assert.equal(updated.resolved_at,null);assert.equal(updated.updates.length,2);assert.deepEqual(updated.updates.map((u:any)=>u.status),['resolved','monitoring']);
    const changed=await raw('/api/public/feed.rss','GET',undefined,null,{'if-none-match':etag!});assert.equal(changed.status,200);assert.match(await changed.text(),/Recovered/);
    await request(path,'PATCH',{title:'PG rename',impact:'critical'});
    const metadata=(await request(path)).incident;assert.equal(metadata.title,'PG rename');assert.equal(metadata.updates.length,2);
    const resolved=(await request(path+'/updates','POST',{status:'resolved',message:'All clear'},201)).incident;assert.ok(resolved.resolved_at);
    await request(path,'PATCH',{is_public:false});assert.ok(!(await (await raw('/api/public/feed.atom','GET',undefined,null)).text()).includes('PG rename'));
    await request(path,'DELETE');await request(path,'GET',undefined,404);assert.equal((await db.queryOne<{n:number}>('SELECT COUNT(*)::int AS n FROM incident_updates WHERE incident_id=$1',[created.incident.id]))!.n,0);
    const fixture=JSON.parse(readFileSync('test/operations/fixtures.json','utf8')),now=Math.floor(Date.now()/1000);
    await db.execute('DELETE FROM monitors');await db.execute('DELETE FROM agents');await db.execute('DELETE FROM ai_channels');
    for(const m of fixture.snapshot.monitors)await db.execute("INSERT INTO monitors(id,name,type,target,active,is_public,created_at,updated_at) VALUES($1,$2,$3,'https://example.com',1,1,$4,$4)",[m.id,m.name,m.type,now]);
    await db.execute("INSERT INTO live_state(id,json,updated_at) VALUES('all',$1,$2) ON CONFLICT(id) DO UPDATE SET json=excluded.json,updated_at=excluded.updated_at",[JSON.stringify({m1:{ts:now,st:1,v:12.5}}),now]);
    await db.execute("INSERT INTO monitor_uptime(monitor_id,days_json,updated_at) VALUES('m1',$1,$2) ON CONFLICT(monitor_id) DO UPDATE SET days_json=excluded.days_json,updated_at=excluded.updated_at",[JSON.stringify([{d:'2026-11-28',t:200,u:199,w:0,avg:12.5}]),now]);
    for(const a of fixture.snapshot.agents) {
      await db.execute('INSERT INTO agents(id,name,token,active,created_at,updated_at) VALUES($1,$2,$1,1,$3,$3)',[a.id,a.name,now]);
      await db.execute('INSERT INTO machine_live(agent_id,cpu_usage,mem_used,mem_total,disk_used,disk_total,load_1,load_5,load_15,reported_at,report_interval_secs,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,60,$11)',[a.id,a.cpu_usage,a.mem_used,a.mem_total,a.disk_used,a.disk_total,a.load_1,a.load_5,a.load_15,a.online?now:now-1000,now]);
    }
    await db.execute("INSERT INTO ai_channels(id,name,base_url,protocol,credential_ciphertext,revision,check_revision,created_at,updated_at) VALUES('c1','Channel','https://example.com','openai','','rc','rc',$1,$1)",[now]);
    await db.execute("INSERT INTO ai_models(id,channel_id,name,model_id,interval_sec,timeout_ms,enabled,is_public,revision,check_revision,created_at,updated_at) VALUES('ai1','c1','Model','model',300,1000,1,0,'rm','rm',$1,$1)",[now]);
    await db.execute("UPDATE ai_runtime SET json=$1 WHERE id=1",[JSON.stringify({models:{ai1:{revision:'rm',channelRevision:'rc',checkedAt:now,outcome:'http_error',latencyMs:200,statusCode:500,total:2,ok:1,recent:[],day:null}},channels:{}})]);
    const metrics=await raw('/metrics','GET',undefined,'operations-read-token');assert.equal(metrics.status,200);assert.equal(await metrics.text(),fixture.prometheus);
    await request('/api/admin/incidents','POST',{title:'not authorized',message:'x'},401,'operations-read-token');
    const before = await db.queryOne<{revision:string}>("SELECT json AS revision FROM live_state WHERE id='public-visibility'");
    const atomic=(await request('/api/admin/incidents','POST',{title:'Atomic',message:'x'},201)).incident;ids.push(atomic.id);
    assert.notEqual((await db.queryOne<{revision:string}>("SELECT json AS revision FROM live_state WHERE id='public-visibility'"))!.revision,before!.revision);
    await db.execute("CREATE FUNCTION operations_reject_update() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''fixture rollback''; END'");
    await db.execute('CREATE TRIGGER operations_reject_update BEFORE INSERT ON incident_updates FOR EACH ROW EXECUTE FUNCTION operations_reject_update()');
    try {await request('/api/admin/incidents/'+atomic.id+'/updates','POST',{status:'resolved',message:'Fail'},503);assert.equal((await request('/api/admin/incidents/'+atomic.id)).incident.status,'investigating');}
    finally {await db.execute('DROP TRIGGER operations_reject_update ON incident_updates');await db.execute('DROP FUNCTION operations_reject_update()');}
    console.log('PASS Worker/PostgreSQL operations: CRUD, ordered timeline, atomic rollback, visibility, cache, token and exact metrics fixture');
  } finally {
    for(const id of ids)await db.execute('DELETE FROM incidents WHERE id=$1',[id]);
    await db.execute("DELETE FROM monitors WHERE id IN ('m0','m1')");await db.execute("DELETE FROM agents WHERE id IN ('a0','a1')");await db.execute("DELETE FROM ai_channels WHERE id='c1'");
  }
}
