import assert from 'node:assert/strict';
import test from 'node:test';
import { createDiagramModel, DiagramLayoutError, layoutDiagram } from '../../src/lib/blockchart/index.js';
import { cacheLayouts } from '../../src/lib/blockchart/layout/layout-cache.js';
import { moduleGeometry } from '../../src/lib/blockchart/geometry.js';
import { signalModel } from '../../src/lib/blockchart/layout/signals.js';
import { fixture } from './helpers.js';

test('layout cache keys the complete ordered view and isolates asynchronous inputs and results', async () => {
  let calls = 0;
  const run = cacheLayouts(async (view) => {
    calls++;
    await Promise.resolve();
    const point = { x: 1, y: 2 };
    return { view, point, alias: point };
  });
  const view = {
    rootGroupId: 'Core',
    layout: { cells: [['a', 'b']] },
    connections: [{ constraint: false, style: { strokeColor: '#abcdef' } }],
  };
  const original = structuredClone(view);
  const pending = run(view);
  view.connections[0].constraint = true;
  const first = await pending;
  assert.deepEqual(first.view, original);
  first.point.x++;
  const hit = await run(original);
  assert.equal(hit.point.x, 1);
  assert.equal(hit.point, hit.alias);
  hit.view.layout.cells[0].reverse();
  assert.deepEqual((await run(original)).view, original);
  assert.equal(calls, 1);
  for (const change of [
    (v) => delete v.rootGroupId,
    (v) => v.layout.cells[0].reverse(),
    (v) => (v.connections[0].style.strokeColor = '#123456'),
    (v) => (v.connections[0].constraint = true),
  ]) {
    const next = structuredClone(original);
    change(next);
    await run(next);
  }
  assert.equal(calls, 5);
});

test('sixteen completed views survive alternating scopes and evict by last use', async () => {
  let calls = 0;
  const run = cacheLayouts(async () => ({ id: ++calls }));
  const views = Array.from({ length: 8 }, (_, i) => [{ i }, { i, rootGroupId: 'Bank' }]).flat();
  for (const view of views) await run(view);
  for (const [i, view] of views.entries()) assert.equal((await run(view)).id, i + 1);
  assert.equal(calls, 16);
  assert.equal((await run(views[0])).id, 1);
  await run({ i: 8 });
  assert.equal((await run(views[0])).id, 1);
  assert.equal((await run(views[1])).id, 18);
});

test('the combined key and layout budget can evict before the entry limit', async () => {
  let calls = 0;
  const run = cacheLayouts(async ({ size = 0 }) => ({ id: ++calls, text: 'x'.repeat(size) }));
  const big = (i) => ({ i, size: 440 * 1024 });
  for (let i = 0; i < 5; i++) await run(big(i));
  assert.equal((await run(big(1))).id, 2);
  assert.equal((await run(big(0))).id, 6);
  for (const item of [{ key: 'x'.repeat(512 * 1024) }, { key: 'x'.repeat(100 * 1024), ...big(9) }]) {
    assert.notEqual((await run(item)).id, (await run(item)).id);
  }
  assert.equal((await run(big(1))).id, 2);
});

test('failures retry and concurrent misses for one view consume only one entry', async () => {
  let calls = 0;
  const run = cacheLayouts(async () => {
    if (++calls === 1) throw new Error('trial failed');
    return { text: 'x'.repeat(440 * 1024) };
  });
  await assert.rejects(run({ i: 0 }), /trial failed/);
  const [a, b] = await Promise.all([run({ i: 0 }), run({ i: 0 })]);
  assert.notEqual(a, b);
  for (let i = 1; i <= 3; i++) await run({ i });
  await run({ i: 0 });
  assert.equal(calls, 6);
});

test('layoutDiagram isolates final Auto routes, scopes, paint and current editor metadata', async () => {
  const raw = fixture();
  raw.groups = [{ id: 'Core', members: ['a', 'b'] }];
  raw.connections[0].label = 'Signal';
  raw.connections[0].style = { label: { repeatAtEnd: 'auto', longThreshold: 1 } };
  const model = createDiagramModel(raw);
  const first = await layoutDiagram(model);
  assert.ok(first.connections[0].labelInstances.some((l) => l.role === 'end'));
  const expected = structuredClone(first);
  first.connections[0].editorKey = 'stale';
  first.connections[0].sections.length = 0;
  const scoped = await layoutDiagram(model, { rootGroupId: 'Core' });
  assert.equal(scoped.rootGroupId, 'Core');
  await assert.rejects(layoutDiagram(model, { rootGroupId: 'missing' }), DiagramLayoutError);
  const hit = await layoutDiagram(createDiagramModel(raw), { rootGroupId: null });
  assert.deepEqual(hit, expected);
  hit.modules[0].ports[0].x++;
  raw.connections[0].style.strokeColor = '#abcdef';
  const changed = await layoutDiagram(createDiagramModel(raw));
  assert.equal(changed.connections[0].style.strokeColor, '#abcdef');
  assert.deepEqual(await layoutDiagram(model), expected);
});

test('a rectangle below its natural width reuses the layout only with unchanged Port inputs', async () => {
  const raw = fixture();
  raw.modules[0].label = 'Long title that sets a minimum width';
  let calls = 0;
  const run = cacheLayouts(async (model) => {
    calls++;
    return moduleGeometry(model.modules[0], model.layout.direction);
  });
  const first = await run(createDiagramModel(raw));
  for (const width of [0.4, 0.5, 1.1]) {
    raw.modules[0].width = width;
    const model = createDiagramModel(raw);
    assert.deepEqual(await run(model), first);
    assert.equal(model.modules[0].width, width);
  }
  assert.equal(calls, 1);
  raw.modules[0].ports[0].side = 'top';
  const changed = await run(createDiagramModel(raw));
  assert.notDeepEqual(changed.portPoints, first.portPoints);
  assert.equal(calls, 2);
  raw.modules[0].width = 10;
  assert.equal((await run(createDiagramModel(raw))).width, 1400);
  assert.equal(calls, 3);
});

test('Auto repeats the first pass and reuses only identical receiver selection and compiled widths', async () => {
  const raw = fixture();
  raw.layout = { direction: 'down' };
  raw.modules[0].ports.push({ id: 'p', direction: 'output' });
  raw.modules[1].ports.push({ id: 'j', direction: 'input' });
  raw.connections[0].label = 'Long receiver label that reserves a wide Port slot';
  raw.connections[0].style = { label: { repeatAtEnd: 'auto', longThreshold: 1 } };
  raw.connections.push({ ...raw.connections[0], from: 'a.p', to: ['b.j'] });
  const model = createDiagramModel(raw);
  const ids = new Set([model.connections[0].id]);
  let first = 0,
    second = 0;
  const run = cacheLayouts(async (view, reuse) => {
    first++;
    const compiled = signalModel(view, ids);
    const match = reuse(ids, compiled);
    if (match) return match;
    second++;
    const { width, portPoints } = moduleGeometry(compiled.modules[1], view.layout.direction);
    return { width, portPoints: { ...portPoints } };
  });
  const edit = (width) => {
    model.modules[1].width = width;
    return run(model);
  };
  const baseline = await edit(1.6);
  const shared = await edit(1.7);
  assert.deepEqual(shared, baseline);
  shared.portPoints.i.x++;
  assert.deepEqual(await edit(1.7), baseline);
  assert.deepEqual(await edit(1.6), baseline);
  assert.deepEqual([first, second], [2, 1]);
  assert.equal((await edit(12)).width, 1680);
  assert.deepEqual([first, second], [3, 2]);
  // Equal reservation widths on opposite inputs must not share a result.
  ids.clear();
  ids.add(model.connections[1].id);
  const swapped = await edit(1.8);
  assert.equal(swapped.width, baseline.width);
  assert.notDeepEqual(swapped.portPoints, baseline.portPoints);
  assert.deepEqual([first, second], [4, 3]);
  model.connections[0].constraint = false;
  await edit(1.8);
  assert.deepEqual([first, second], [5, 4]);
});
