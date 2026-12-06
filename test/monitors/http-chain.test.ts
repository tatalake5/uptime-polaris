import assert from 'node:assert/strict';
import fixtures from './fixtures/http-chain.json';
import { ChainRedactor, chainTemplateVariables, extractChainJson, httpChainFieldsError, httpChainOptionsError, interpolateChainTemplate } from '../../shared/http-chain';
import { isQueueMonitor } from '../../backends/worker/src/lib/jobs/tick';
import { queueEligible } from '../../backends/worker/src/lib/queue/producer';
import type { Monitor } from '../../backends/worker/src/types';

for (const fixture of fixtures.validation) {
  for (const local of ['server', 'worker'] as const) assert.equal(httpChainOptionsError(fixture.options, local), fixture.error, fixture.name);
}
for (const { error, ...fields } of fixtures.fields.filter(row => row.error.startsWith('http_chain_'))) assert.equal(httpChainFieldsError(fields, 'https://example.com/start'), error);
for (const fixture of fixtures.extraction) assert.equal(extractChainJson(fixture.value, fixture.path), fixture.expected);
assert.deepEqual(chainTemplateVariables('Bearer {{token}}/{{id}}'), ['token', 'id']);
assert.equal(interpolateChainTemplate('{{token}}/{{token}}', new Map([['token', '{{literal}}']])), '{{literal}}/{{literal}}');
assert.throws(() => interpolateChainTemplate('{{missing}}', new Map()));
assert.equal(chainTemplateVariables('{{broken}'), null);
const queued = { active: 1, type: 'http_chain', options_json: JSON.stringify(fixtures.validation[0].options) } as Monitor;
assert.ok(isQueueMonitor(queued));
assert.ok(queueEligible(queued));
const redactor = new ChainRedactor();
redactor.add('orchid/+"');
assert.equal(redactor.redact('orchid/+" orchid%2F%2B%22 orchid/+\\"'), '[REDACTED] [REDACTED] [REDACTED]');
redactor.headers([['Authorization', 'Bearer magnolia'], ['Cookie', 'sid=camellia; route=iris'], ['Set-Cookie', 'id=lotus; HttpOnly'], ['X-API-Key', 'tulip']]);
for (const value of ['magnolia', 'camellia', 'iris', 'lotus', 'tulip']) assert.equal(redactor.redact(value), '[REDACTED]');
console.log(`PASS HTTP chain shared contract: ${fixtures.validation.length} validation and ${fixtures.extraction.length} extraction fixtures`);
