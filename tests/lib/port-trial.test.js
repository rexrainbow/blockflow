import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createDiagramModel, layoutDiagram } from '../../src/lib/blockchart/index.js';
import { createPortTrial } from '../../src/lib/blockchart/layout/port-trial.js';
import { createCandidateRouter } from '../../src/lib/blockchart/layout/routing-trial.js';
import { routeOrthogonal } from '../../src/lib/shared/orthogonal.js';
import { translateNode, translatePort } from '../../src/lib/blockchart/layout/translate.js';

test('rejected and partially routed port trials leave the whole scene intact', async () => {
  const document = JSON.parse(
    await readFile(new URL('../../examples/blockchart/port-adjustment.json', import.meta.url)),
  );
  document.layout.portAdjustment = 'fixed';
  const model = createDiagramModel(document);
  const layout = await layoutDiagram(model);
  const node = layout.modules.find((n) => n.id === 'Processor');
  const first = layout.connections[0],
    second = layout.connections[1];
  const record = { owner: node.id, port: 'overlay_in', helpers: [] };
  layout._gridChannels = [{ nodes: [node] }];
  const before = structuredClone(layout);
  function candidate() {
    const trial = createPortTrial(layout, [record]);
    const ports = trial.layout.modules.find((n) => n.id === node.id).ports;
    assert.equal(ports[1], node.ports[1]);
    translatePort(
      ports.find((p) => p.id === record.port),
      0,
      1,
    );
    return trial;
  }
  const selected = new Set([first.id]);
  let calls = 0;
  const search = createCandidateRouter((...args) => {
    calls++;
    return routeOrthogonal(...args);
  });
  const retry = candidate();
  assert.equal(
    retry.commit(model, selected, () => false, search),
    false,
  );
  const searches = calls;
  assert.ok(searches > 0);
  const copy = candidate();
  assert.equal(
    copy.commit(model, selected, () => false, search),
    false,
  );
  assert.equal(calls, searches);
  assert.deepEqual(copy.layout.connections, retry.layout.connections);
  assert.notEqual(
    copy.layout.connections[0].sections[0].points[1],
    retry.layout.connections[0].sections[0].points[1],
  );
  assert.deepEqual(layout, before);
  const reject = candidate();
  assert.equal(
    reject.commit(model, selected, (scene) => {
      assert.equal(scene.connections.length, layout.connections.length);
      assert.equal(scene.connections[1], second);
      assert.notEqual(scene.connections[0].sections, first.sections);
      return false;
    }),
    false,
  );
  assert.deepEqual(layout, before);

  const broken = structuredClone(model);
  broken.connections.find((e) => e.id === second.id).target.portId = 'missing';
  const failed = candidate();
  assert.equal(
    failed.commit(broken, new Set([first.id, second.id]), () => assert.fail('unexpected scoring')),
    false,
  );
  assert.notEqual(failed.layout.connections[0].sections, first.sections);
  assert.deepEqual(layout, before);

  assert.equal(
    candidate().commit(model, selected, () => true),
    true,
  );
  assert.equal(layout._gridChannels[0].nodes[0], node);
  assert.equal(node.ports[0].y, before.modules.find((n) => n.id === node.id).ports[0].y + 1);
  assert.equal(layout.connections[1], second);
});

test('moving a terminal isolates its anchor, wrapper and signal helpers until publication', () => {
  const geometry = (id) => ({ id, x: 0, y: 0, labelPosition: { x: 1, y: 2 }, labelBounds: { x: 2, y: 3 } });
  const helper = { ...geometry('signal'), ports: [geometry('in'), geometry('out')] };
  const wrapper = geometry('wrapper');
  const terminal = { ...geometry('t'), anchor: { x: 5, y: 5 } };
  const scene = {
    modules: [helper, geometry('other')],
    groups: [wrapper],
    terminals: [terminal],
    connections: [],
  };
  const before = structuredClone(scene);
  const trial = createPortTrial(scene, [{ terminal: 't', wrapper: 'wrapper', helpers: ['signal'] }]);
  for (const n of [trial.layout.modules[0], trial.layout.groups[0], trial.layout.terminals[0]])
    translateNode(n, 0, 3);
  assert.equal(trial.layout.modules[1], scene.modules[1]);
  assert.deepEqual(scene, before);
  assert.equal(
    trial.commit({ connections: [] }, new Set(), () => true),
    true,
  );
  assert.equal(terminal.anchor.y, 8);
  assert.equal(wrapper.labelBounds.y, 6);
  assert.equal(helper.ports[0].labelPosition.y, 5);
});
