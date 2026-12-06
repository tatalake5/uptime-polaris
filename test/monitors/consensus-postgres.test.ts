import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { DBAdapter } from '../../backends/worker/src/lib/db/adapter';
import { withDBScope } from '../../backends/worker/src/lib/db/factory';
import { scheduleAgentProbeJobs, pollAgentProbeJobs, submitAgentProbeResult, sourceVersion } from '../../backends/worker/src/lib/agent/probes';
import { monitorProbeDetail, runConsensusRound } from '../../backends/worker/src/lib/monitor/consensus';
import { ExternalRequestBudget } from '../../backends/worker/src/lib/http/request-budget';
import { deleteMonitor } from '../../backends/worker/src/lib/monitor/writes';
import type { Agent, Env, Monitor } from '../../backends/worker/src/types';

export async function testPostgresConsensus(db: DBAdapter, url: string) {
  const now = Math.floor(Date.now()/60000)*60;
  const agents: Agent[] = [];
  for (let i=0;i<2;i++) {
    const id=crypto.randomUUID();
    await db.execute('INSERT INTO agents(id,name,token,created_at,updated_at) VALUES($1,$2,$3,$4,$4)',[id,`private-${i}.corp`,crypto.randomUUID(),now]);
    await db.execute('INSERT INTO machine_live(agent_id,updated_at,reported_at,report_interval_secs,probe_capabilities,region) VALUES($1,$2,$2,60,$3,$4)',[id,now,JSON.stringify(['probe_http']),'private-host,US']);
    agents.push((await db.queryOne<Agent>('SELECT * FROM agents WHERE id=$1',[id]))!);
  }
  const id=crypto.randomUUID();
  const options={check_sources:agents.map(a=>({type:'agent',agent_id:a.id})),check_consensus:'majority'};
  await db.execute('INSERT INTO monitors(id,name,type,target,options_json,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$6)',[id,'PG Consensus','http','https://example.test',JSON.stringify(options),now]);
  let monitor=(await db.queryOne<Monitor>('SELECT * FROM monitors WHERE id=$1',[id]))!;
  await withDBScope({DATABASE_TYPE:'postgres',DATABASE_URL:url} as Env,async env=>{
    await scheduleAgentProbeJobs(env,[monitor],now);
    await scheduleAgentProbeJobs(env,[monitor],now);
    assert.equal(Number((await db.queryOne<{n:string}>('SELECT COUNT(*) n FROM agent_probe_jobs WHERE monitor_id=$1',[id]))!.n),2);
    await db.execute(readFileSync('database/schema/postgres/0037_monitor_consensus.postgres.sql','utf8'));
    for (const [i,agent] of agents.entries()) {
      const jobs=await pollAgentProbeJobs(env,agent,now);
      assert.equal(jobs.length,1);
      const result={run_id:jobs[0].run_id,lease_token:jobs[0].lease_token,status:i,latency_ms:10+i*10,status_code:200,observed_at:now+1,message:'private target',addons:{}};
      assert.equal(await submitAgentProbeResult(env,agent,result,now+1),'accepted');
      assert.equal(await submitAgentProbeResult(env,agent,result,now+1),'duplicate');
    }
    const round=await runConsensusRound(env,monitor,undefined,now+60,new ExternalRequestBudget());
    assert.equal(round.status,2);assert.equal(round.latency_ms,20);assert.equal(round.valid_nodes,2);
    const detail=await monitorProbeDetail(env,monitor,now+60,true);
    assert.deepEqual(detail.probe_nodes.map(n=>[n.status,n.latency_ms,n.country,n.history.length]),[[0,10,'US',1],[1,20,'US',1]]);
    assert.ok(!JSON.stringify(detail).includes('private-'));
    await db.execute('UPDATE agents SET active=0 WHERE id=$1',[agents[0].id]);
    assert.equal((await runConsensusRound(env,monitor,undefined,now+60,new ExternalRequestBudget())).status,1);
    await db.execute('UPDATE agents SET active=0 WHERE id=$1',[agents[1].id]);
    assert.equal((await runConsensusRound(env,monitor,undefined,now+60,new ExternalRequestBudget())).status,4);
    await db.execute('UPDATE monitors SET target=$1 WHERE id=$2',['https://changed.test',id]);
    monitor=(await db.queryOne<Monitor>('SELECT * FROM monitors WHERE id=$1',[id]))!;
    assert.deepEqual((await monitorProbeDetail(env,monitor,now+60,false)).probe_nodes[0].history,[]);
    const localOptions={check_sources:[{type:'worker'},options.check_sources[0]],check_consensus:'all_down'};
    await db.execute('UPDATE monitors SET options_json=$1 WHERE id=$2',[JSON.stringify(localOptions),id]);
    monitor=(await db.queryOne<Monitor>('SELECT * FROM monitors WHERE id=$1',[id]))!;
    const version=await sourceVersion(monitor,{type:'worker'});
    await db.execute('INSERT INTO monitor_probe_samples(monitor_id,node_id,scheduled_at,source_version,observed_at,status,latency_ms) VALUES($1,$2,$3,$4,$3,1,12)',[id,'worker',now,version]);
    const local=await monitorProbeDetail(env,monitor,now+60,true);assert.equal(local.probe_nodes[0].latency_ms,12);
    await deleteMonitor(env,id);
    assert.equal(Number((await db.queryOne<{n:string}>('SELECT COUNT(*) n FROM monitor_probe_samples WHERE monitor_id=$1',[id]))!.n),0);
  });
  for (const agent of agents) await db.execute('DELETE FROM agents WHERE id=$1',[agent.id]);
  console.log('PASS Postgres consensus: node task uniqueness, repeatable migration, lease/results, BIGINT normalization, consensus, privacy, configuration and deletion');
}
