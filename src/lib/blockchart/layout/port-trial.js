import { evaluateRoutedTrial } from './routing-trial.js';

/** A port candidate reads the whole layout. Only its movable geometry is writable. */
export function createPortTrial(result, records) {
  const copies = new Map();
  function own(node, copy) {
    copies.set(node, copy);
    return copy;
  }
  const layout = {
    ...result,
    modules: result.modules.map((node) => {
      if (records.some((r) => r.helpers.includes(node.id))) return own(node, structuredClone(node));
      if (!records.some((r) => r.owner === node.id)) return node;
      const ports = node.ports.map((p) =>
        records.some((r) => r.owner === node.id && r.port === p.id) ? structuredClone(p) : p,
      );
      return own(node, { ...node, ports });
    }),
  };
  if (records.some((r) => r.terminal !== undefined))
    layout.terminals = result.terminals.map((t) =>
      records.some((r) => r.terminal === t.id) ? own(t, structuredClone(t)) : t,
    );
  if (records.some((r) => r.wrapper !== undefined))
    layout.groups = result.groups.map((g) =>
      records.some((r) => r.wrapper === g.id) ? own(g, structuredClone(g)) : g,
    );

  return {
    layout,
    commit(model, selected, accept, search) {
      // Ordinary routing replaces sections and routingInfo on selected branches.
      layout.connections = result.connections.map((edge) => (selected.has(edge.id) ? { ...edge } : edge));
      if (!evaluateRoutedTrial(layout, model, { selected, accept, routeOptions: { search } })) return false;
      // Grid and Auto channel plans keep references to the original node objects.
      for (const [node, copy] of copies) Object.assign(node, copy);
      result.connections = layout.connections;
      return true;
    },
  };
}
