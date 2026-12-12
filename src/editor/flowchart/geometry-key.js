import { measureNode } from '../../lib/flowchart/geometry.js';

// Only omit known paint fields. A new style property invalidates reuse by default.
function geometryStyle({
  fillColor,
  borderColor,
  borderRadius,
  borderStyle,
  color,
  opacity,
  textAlign,
  strokeColor,
  lineStyle,
  labelBackgroundColor,
  ...geometry
}) {
  return geometry;
}

/** Compare normalized inputs in authoring order. Group and edge labels affect routes. */
export function geometryKey(model) {
  return JSON.stringify({
    layout: model.layout,
    nodes: model.nodes.map((node) => {
      const { label, style, ...rest } = node;
      return [rest, geometryStyle(style), measureNode(node)];
    }),
    groups: model.groups.map(({ style, ...group }) => [group, geometryStyle(style)]),
    edges: model.edges.map(({ style, ...edge }) => [edge, geometryStyle(style)]),
  });
}
