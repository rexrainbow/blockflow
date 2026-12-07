export function otherNodeLabelBounds(result, port) {
  return [...result.modules, ...result.groups]
    .flatMap((node) => [
      ...(!node.style.label.hidden && node.labelBounds ? [node.labelBounds] : []),
      ...(node.ports ?? []).filter((p) => p !== port && !p.style.hidden).map((p) => p.labelBounds),
    ])
    .filter(Boolean);
}

export function netLabelBounds(result) {
  return result.connections.flatMap((edge) =>
    [edge.signalLabel, edge.signalEndLabel, ...(edge.labelInstances ?? [])]
      .filter(Boolean)
      .map((label) => label.bounds),
  );
}
