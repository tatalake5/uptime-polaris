import assert from 'node:assert/strict';
import fixtures from './fixtures/monitor-alerts.json';
import { MONITOR_ALERT_RANGES, monitorAlertOptionsError } from '../../shared/monitor-alerts';
import { monitorAlertPolicy } from '../../backends/worker/src/lib/monitor/alerts';
import { applyMaintenanceToAlerts, buildReading, notificationTransition } from '../../backends/worker/src/lib/jobs/tick';
import { DOWN, PENDING, UP, WARN, type LiveEntry, type Monitor, type Status } from '../../backends/worker/src/types';

for (const fixture of fixtures) {
  const policy = monitorAlertPolicy({ type: fixture.type as Monitor['type'], options_json: JSON.stringify(fixture.options) }, fixture.defaultRetries);
  let previous: LiveEntry | undefined;
  for (const step of fixture.steps) {
    const entry = buildReading({ status: step.primary as Status, latencyMs: 1, statusCode: 200, message: '' },
      step.warning ? { ssl: { st: WARN, days: 1, msg: '', ts: 100 } } : {}, previous, 100, { ...policy, observationFresh: step.fresh }).entry;
    assert.deepEqual([entry.st, entry.fails, entry.successes, notificationTransition(previous, entry) !== null],
      [step.status, step.fails, step.successes, step.notify], fixture.name);
    previous = entry;
  }
}

for (const [field, [min, max]] of Object.entries(MONITOR_ALERT_RANGES)) {
  for (const value of [null, true, '2', [], {}, min - 1, max + 1, 1.5, Infinity, NaN]) {
    assert.equal(monitorAlertOptionsError({ [field]: value }), `${field}_invalid`);
  }
  for (const value of [min, max]) assert.equal(monitorAlertOptionsError({ [field]: value }), null);
}

const monitor = { id: 'fixture', name: 'fixture', type: 'http', target: 'https://example.test', group_id: 'group',
  options_json: JSON.stringify({ alert_repeat_interval_sec: 60, notificationChannelIds: ['selected'] }) } as Monitor;
const down: LiveEntry = { st: DOWN, stable_st: DOWN, ts: 100, v: 1, code: 500, msg: 'down', fails: 2, last_alert_at: 100 };
function alerts(at: number, previous: LiveEntry = down, entry = { ...previous }, suppressed = false, current = monitor) {
  const events = applyMaintenanceToAlerts([current], { fixture: previous }, { fixture: entry }, [], suppressed, at);
  return { events, entry };
}
assert.equal(alerts(159).events.length, 0);
const repeat = alerts(160);
assert.equal(repeat.events.length, 1);
assert.equal(repeat.events[0].eventKey, 'repeat');
assert.deepEqual(repeat.events[0].notificationChannelIds, ['selected']);
assert.equal(repeat.entry.last_alert_at, 160);
assert.equal(alerts(161, repeat.entry).events.length, 0);
assert.equal(alerts(200, down, { ...down }, true).events.length, 0);
assert.equal(alerts(200, down, { ...down, st: PENDING }).events.length, 0);
assert.equal(alerts(200, down, { ...down, source_available: false }).events.length, 0);
assert.equal(alerts(200, down, { ...down, st: UP }).entry.last_alert_at, undefined);
for (const options of [{}, { alert_repeat_interval_sec: 0 }, { alert_repeat_interval_sec: 60, notificationEnabled: false }]) {
  assert.equal(alerts(200, down, { ...down }, false, { ...monitor, options_json: JSON.stringify(options) }).events.length, 0);
}
const held = { ...down, alert_pending: true };
assert.equal(alerts(200, held).events[0].eventKey, 'maintenance-ended');
assert.equal(alerts(200, held).events.length, 1);
assert.equal(alerts(200, held, { ...held, st: UP }).events.length, 0);
console.log('PASS monitor alert policy: shared fixtures, validation, recovery, repeats, routing and maintenance');
