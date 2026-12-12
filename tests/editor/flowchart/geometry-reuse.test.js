import test from 'node:test';
import assert from 'node:assert/strict';
import { createLayoutJobRunner, runLayoutJob } from '../../../src/editor/flowchart/layout-job.js';
import { LayoutService } from '../../../src/editor/flowchart/services/layout.js';
import { routeGraph } from '../../../src/lib/flowchart/layout/index.js';

function fixture() {
  return {
    version: 1,
    diagram: { name: 'Review' },
    nodes: [
      { id: 'A', label: 'A', style: { fontSize: 11.3 } },
      { id: 'B', label: 'B' },
      { id: 'N', type: 'note', label: 'Hint', attachTo: 'A', side: 'right' },
    ],
    edges: [
      { from: 'A', to: 'B', label: 'Next' },
      { from: 'A', to: 'N', kind: 'association' },
    ],
    groups: [
      { id: 'Inner', members: ['A', 'B', 'N'] },
      { id: 'Outer', members: ['Inner'] },
    ],
  };
}

test('same-size text and paint reuse routes while refreshing bounds, styles, caption and SVG', async (t) => {
  const compute = t.mock.fn(routeGraph);
  const run = createLayoutJobRunner(compute);
  const document = fixture();
  const first = await run({ document, revision: 1 });
  assert.equal(first.error, undefined);
  const oldWidth = first.layout.nodes[0].labelBounds.width;
  first.layout.nodes[0].x = 9999;
  first.layout.edges[0].sections.length = 0;
  document.diagram.style = {
    node: { fillColor: '#abc', borderStyle: 'dotted' },
    edge: { strokeColor: '#def', lineStyle: 'dashed' },
    note: { opacity: 0.5 },
  };
  document.diagram.caption = 'A new caption';
  document.groups[0].style = { borderColor: '#ffa' };
  document.nodes[0].label = 'Hello';
  document.nodes[2].label = '說明';
  document.edges[0].style = { labelBackgroundColor: '#777' };
  const before = structuredClone(document);
  for (const revision of [2, 3]) {
    const reply = await run({ document, revision });
    assert.deepEqual(reply, await runLayoutJob({ document, revision }));
    assert.notEqual(reply.layout.nodes[0].labelBounds.width, oldWidth);
    reply.layout.groups[0].style.fillColor = '#000000';
    reply.layout.nodes[0].labelBounds.x = 9999;
  }
  assert.deepEqual(document, before);
  assert.equal(compute.mock.callCount(), 1);
});

test('changes affecting placement, routing or labels recompute and invalid edits remain errors', async (t) => {
  const compute = t.mock.fn(routeGraph);
  const run = createLayoutJobRunner(compute);
  const document = fixture();
  let revision = 0;
  for (const edit of [
    () => {},
    () => (document.nodes[0].label = 'A label that grows the node'),
    () => (document.edges[0].style = { strokeWidth: 3 }),
    () => (document.edges[0].label = 'Then'),
    () => (document.edges[0].arrow = false),
    () => (document.groups[0].label = 'Changed'),
    () => (document.nodes[2].side = 'left'),
    () => (document.layout = { direction: 'right' }),
    () => document.edges.reverse(),
  ]) {
    edit();
    const data = { document, revision: ++revision };
    const reply = await run(data);
    assert.equal(reply.error, undefined);
    assert.deepEqual(reply, await runLayoutJob(data));
    assert.equal(compute.mock.callCount(), revision);
  }
  const invalid = structuredClone(document);
  invalid.nodes[0].style.fillColor = 'bad';
  const bad = { document: invalid, revision: revision + 1 };
  assert.deepEqual(await run(bad), await runLayoutJob(bad));
  assert.ok((await run(bad)).error);
  assert.equal(await run(null), null);
  assert.deepEqual(await run({ document, revision }), await runLayoutJob({ document, revision }));
  assert.equal(compute.mock.callCount(), revision);
});

test('a late route completion cannot replace the newer Worker baseline', async (t) => {
  const gate = Promise.withResolvers();
  const compute = t.mock.fn(async (model, geometry) => {
    if (model.layout.direction === 'down') await gate.promise;
    return routeGraph(model, geometry);
  });
  const run = createLayoutJobRunner(compute);
  const first = run({ document: fixture(), revision: 1 });
  const document = { ...fixture(), layout: { direction: 'right' } };
  assert.ok((await run({ document, revision: 2 })).layout);
  gate.resolve();
  assert.ok((await first).layout);
  document.nodes[0].label = 'Ok';
  assert.deepEqual(await run({ document, revision: 3 }), await runLayoutJob({ document, revision: 3 }));
  assert.equal(compute.mock.callCount(), 2);
});

test('only compatible edits on an idle, successful Worker skip the 180 ms delay', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const service = new LayoutService(() => {});
  const sent = [];
  service.createWorker = () => ({ postMessage: (data) => sent.push(data), terminate() {} });
  const submit = (document, delay) => {
    const count = sent.length;
    service.request(document);
    if (delay) {
      t.mock.timers.tick(delay - 1);
      assert.equal(sent.length, count);
    }
    t.mock.timers.tick(delay ? 1 : 0);
    assert.equal(sent.length, count + 1);
    assert.deepEqual(sent.at(-1), { document, revision: service.revision });
  };
  const complete = (result) => service.worker.onmessage({ data: { revision: service.revision, ...result } });
  const document = fixture();
  submit(document, 180);
  complete({ layout: {} });
  document.nodes[0].label = 'Ok';
  submit(document, 0);
  complete({ layout: {} });
  document.diagram.style = { node: { fillColor: '#ccc' } };
  submit(document, 0);
  submit(document, 180); // busy Worker discarded
  complete({ error: 'failed' });
  submit(document, 180);
  complete({ layout: {} });
  document.edges[0].style = { strokeWidth: 2 };
  submit(document, 180);
  complete({ layout: {} });
  submit({}, 180);
  service.dispose();
});
