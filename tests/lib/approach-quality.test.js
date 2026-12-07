import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocalScorer } from '../../src/lib/blockchart/layout/approach-quality.js';

const section = (...pairs) => [{ points: pairs.map(([x, y]) => ({ x, y })) }];
test('unchanged approach segments retain their hits while a shifted rail changes clearance and contacts', () => {
  const route = (y) => section([0, 0], [10, 0], [10, y], [40, y], [40, 0], [50, 0]);
  const edge = { id: 'move', style: { strokeWidth: 2 }, sections: route(22) };
  const peer = {
    id: 'wide',
    style: { strokeWidth: 2 },
    netStyle: { strokeWidth: 10 },
    sections: section([15, 12], [35, 12]),
  };
  const score = createLocalScorer(edge, [peer]);
  const near = score(route(22));
  assert.deepEqual(near, {
    near: 1,
    nearSpan: 20,
    missing: 2,
    overlap: 0,
    contacts: 0,
    nearNets: new Set(['wide']),
    contactNets: new Set(),
  });
  assert.equal(score(route(24)).near, 0);
  const overlap = score(route(12));
  assert.equal(overlap.overlap, 20);
  assert.equal(overlap.contacts, 1);
  assert.deepEqual(score(route(22)), near);
  peer.sections = section([15, 52], [35, 52]);
  assert.equal(createLocalScorer(edge, [peer])(route(22)).near, 0);
});
