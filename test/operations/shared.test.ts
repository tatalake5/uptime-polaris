import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { badgeOptions, badgeValue, canonicalJson, etagMatches, metricsFamilies, outputEtag, renderBadge, renderFeed, renderPrometheus, validateIncident, xml } from '../../shared/status-operations';
const fixture = JSON.parse(readFileSync('test/operations/fixtures.json','utf8'));
for (const row of fixture.validation) assert.equal(validateIncident(row.input,row.mode),row.error,row.name);
for (const row of fixture.badgeQueries) {
  const result = badgeOptions(new URLSearchParams(row.query));
  if (row.error) assert.equal(result,row.error);
  else assert.deepEqual(result,{ metric:row.metric,style:row.style,...(row.label !== undefined ? {label:row.label} : {}) });
}
for (const row of fixture.badges) {
  const value = badgeValue(row.metric,row.statuses,row.percentages);
  const actual = renderBadge(row.label,value.value,value.color,row.style);
  assert.equal(actual,row.svg);
  assert.equal(outputEtag(actual),row.etag);
  assert.ok(etagMatches(`"unrelated", ${row.etag}`,row.etag));
  assert.ok(etagMatches(row.etag.replace('W/',''),row.etag));
  assert.ok(!etagMatches('"old"',row.etag));
}
assert.equal(xml('\u0000<&"\'>'),'\ufffd&lt;&amp;&quot;&apos;&gt;');
assert.equal(renderPrometheus(metricsFamilies(fixture.snapshot)),fixture.prometheus);
for (const format of ['rss','atom'] as const) {
  const meta = {...fixture.metadata,path:'/api/public/feed.'+format};
  assert.equal(renderFeed(format,meta,fixture.incidents),fixture[format]);
  assert.ok(!fixture[format].includes('private-secret'));
}
assert.equal(canonicalJson({z:'<>&',a:'\u2028'}),'{"a":"\\u2028","z":"<>&"}');
console.log('PASS status operations shared fixtures: validation, SVG, XML, ETag, feeds and Prometheus');
