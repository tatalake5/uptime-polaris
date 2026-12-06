import assert from 'node:assert/strict';
import fixtures from './fixtures/monitor-consensus.json';
import { multiProbeOptionsError, probeConsensus, probeSampleMaxAge, type CheckConsensus, type ProbeSample } from '../../shared/monitor-consensus';
import { buildReading, notificationTransition } from '../../backends/worker/src/lib/jobs/tick';
import type { LiveEntry } from '../../backends/worker/src/types';

for (const fixture of fixtures.consensus) {
  assert.deepEqual(probeConsensus(fixture.strategy as CheckConsensus, fixture.samples as ProbeSample[]), fixture.expected, fixture.name);
}
for (const fixture of fixtures.validation) {
  assert.equal(multiProbeOptionsError(fixture.type, fixture.options, fixture.local as 'server' | 'worker') ?? '', fixture.error, fixture.name);
}
assert.equal(probeSampleMaxAge(60, 10000), 120);
assert.equal(probeSampleMaxAge(60, 120000), 180);
let previous: LiveEntry | undefined;
for (const [primary, status, fails, notify] of [[0,4,1,false],[4,4,0,false],[0,4,1,false],[0,0,2,true],[4,4,0,false],[1,0,0,false],[1,1,0,true]] as const) {
  const entry = buildReading({ status: primary, latencyMs: 1, statusCode: 0, message: '' }, {}, previous, 100, { maxRetries: 2, recoveryThreshold: 2 }).entry;
  assert.deepEqual([entry.st, entry.fails, notificationTransition(previous, entry) !== null], [status,fails,notify]);
  previous=entry;
}
console.log(`PASS consensus: ${fixtures.consensus.length} verdicts, ${fixtures.validation.length} validations, alert continuity`);
