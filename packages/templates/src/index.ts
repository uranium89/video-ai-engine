import type {
  ChartContent,
  ComparisonContent,
  DiagramContent,
  ProjectProfile,
  SceneSource,
} from '@video-ai-engine/contracts';
import { computeSafeBox, fitTextFontSize } from './layout.js';
import {
  TEMPLATE_EXPANDER_VERSION,
  TemplateOverflowError,
  type ScenePrimitive,
} from './primitives.js';

export * from './primitives.js';
export * from './layout.js';

function basePrimitives(scene: SceneSource, profile: ProjectProfile): ScenePrimitive[] {
  const out: ScenePrimitive[] = [
    {
      id: `${scene.id}:bg`,
      kind: 'background',
      z: 0,
      assetRef: scene.background,
      width: profile.width,
      height: profile.height,
    },
  ];
  const sortedActors = [...scene.actors].sort((a, b) => a.z - b.z || a.id.localeCompare(b.id));
  for (const a of sortedActors) {
    out.push({
      id: `${scene.id}:actor:${a.id}`,
      kind: 'actor',
      z: 100 + a.z,
      actorId: a.id,
      assetRef: a.asset,
      x: a.position[0],
      y: a.position[1],
      scale: a.scale,
    });
  }
  return out;
}

function expandPresenter(scene: SceneSource, profile: ProjectProfile): ScenePrimitive[] {
  const safe = computeSafeBox(profile.width, profile.height);
  const out = basePrimitives(scene, profile);
  if (scene.content.kind !== 'presenter') return out;

  const actor = scene.actors[0];
  const actorOnLeft = actor === undefined || actor.position[0] < profile.width * 0.5;
  const panelW = Math.round(safe.width * 0.56);
  const panelX = actorOnLeft ? safe.x + safe.width - panelW : safe.x;
  const panelY = Math.round(safe.y + safe.height * 0.14);
  const panelH = Math.round(safe.height * 0.52);

  out.push({
    id: `${scene.id}:panel`,
    kind: 'rect',
    z: 20,
    x: panelX,
    y: panelY,
    width: panelW,
    height: panelH,
    fill: '#0f172a',
    stroke: '#38bdf8',
    radius: Math.round(16 * safe.scale),
  });

  const pad = Math.round(40 * safe.scale);
  const textMaxW = panelW - pad * 2;
  const headingSize = fitTextFontSize(
    scene.content.heading,
    Math.round(56 * safe.scale),
    Math.round(28 * safe.scale),
    textMaxW,
    2,
    `/scenes/${scene.id}/content/heading`,
  );

  out.push({
    id: `${scene.id}:heading`,
    kind: 'text',
    z: 210,
    x: panelX + pad,
    y: panelY + pad,
    maxWidth: textMaxW,
    text: scene.content.heading,
    fontSize: headingSize,
    align: 'left',
    color: '#f8fafc',
    weight: 'bold',
  });

  if (scene.content.body !== undefined) {
    const bodySize = fitTextFontSize(
      scene.content.body,
      Math.round(30 * safe.scale),
      Math.round(18 * safe.scale),
      textMaxW,
      5,
      `/scenes/${scene.id}/content/body`,
    );
    out.push({
      id: `${scene.id}:body`,
      kind: 'text',
      z: 211,
      x: panelX + pad,
      y: panelY + pad + Math.round(headingSize * 2.1),
      maxWidth: textMaxW,
      text: scene.content.body,
      fontSize: bodySize,
      align: 'left',
      color: '#cbd5e1',
      weight: 'normal',
    });
  }

  return out;
}

function expandDialogue(scene: SceneSource, profile: ProjectProfile): ScenePrimitive[] {
  const safe = computeSafeBox(profile.width, profile.height);
  const out = basePrimitives(scene, profile);
  if (scene.content.kind !== 'dialogue') return out;

  if (scene.actors.length === 2) {
    const [a0, a1] = scene.actors;
    if (a0 !== undefined && a1 !== undefined && Math.abs(a0.position[0] - a1.position[0]) < 120 * safe.scale) {
      throw new TemplateOverflowError(
        `Dialogue actors "${a0.id}" and "${a1.id}" are positioned too close together.`,
        `/scenes/${scene.id}/actors`,
      );
    }
  }

  if (scene.content.heading !== undefined) {
    const headingSize = fitTextFontSize(
      scene.content.heading,
      Math.round(48 * safe.scale),
      Math.round(24 * safe.scale),
      safe.width - Math.round(80 * safe.scale),
      1,
      `/scenes/${scene.id}/content/heading`,
    );
    out.push({
      id: `${scene.id}:heading`,
      kind: 'text',
      z: 210,
      x: safe.x,
      y: safe.y + Math.round(16 * safe.scale),
      maxWidth: safe.width,
      text: scene.content.heading,
      fontSize: headingSize,
      align: 'center',
      color: '#f8fafc',
      weight: 'bold',
    });
  }
  return out;
}

function expandTitle(scene: SceneSource, profile: ProjectProfile): ScenePrimitive[] {
  const safe = computeSafeBox(profile.width, profile.height);
  const out = basePrimitives(scene, profile);
  if (scene.content.kind !== 'title') return out;

  const maxW = Math.round(safe.width * 0.84);
  const cx = safe.x + Math.round((safe.width - maxW) / 2);
  const headingSize = fitTextFontSize(
    scene.content.heading,
    Math.round(76 * safe.scale),
    Math.round(32 * safe.scale),
    maxW,
    2,
    `/scenes/${scene.id}/content/heading`,
  );

  out.push({
    id: `${scene.id}:accent`,
    kind: 'rect',
    z: 20,
    x: safe.x + Math.round(safe.width * 0.42),
    y: Math.round(profile.height * 0.32),
    width: Math.round(safe.width * 0.16),
    height: Math.max(4, Math.round(6 * safe.scale)),
    fill: '#38bdf8',
  });

  out.push({
    id: `${scene.id}:heading`,
    kind: 'text',
    z: 210,
    x: cx,
    y: Math.round(profile.height * 0.36),
    maxWidth: maxW,
    text: scene.content.heading,
    fontSize: headingSize,
    align: 'center',
    color: '#f8fafc',
    weight: 'bold',
  });

  if (scene.content.body !== undefined) {
    const bodySize = fitTextFontSize(
      scene.content.body,
      Math.round(34 * safe.scale),
      Math.round(18 * safe.scale),
      maxW,
      3,
      `/scenes/${scene.id}/content/body`,
    );
    out.push({
      id: `${scene.id}:body`,
      kind: 'text',
      z: 211,
      x: cx,
      y: Math.round(profile.height * 0.56),
      maxWidth: maxW,
      text: scene.content.body,
      fontSize: bodySize,
      align: 'center',
      color: '#cbd5e1',
      weight: 'normal',
    });
  }

  return out;
}

function expandComparison(
  scene: SceneSource,
  content: ComparisonContent,
  profile: ProjectProfile,
): ScenePrimitive[] {
  const safe = computeSafeBox(profile.width, profile.height);
  const out = basePrimitives(scene, profile);
  const [left, right] = content.items;
  if (left.unit !== right.unit) {
    throw new TemplateOverflowError(
      `Comparison items must share the same unit ("${left.unit}" vs "${right.unit}").`,
      `/scenes/${scene.id}/content/items`,
    );
  }

  const headingSize = fitTextFontSize(
    content.heading,
    Math.round(52 * safe.scale),
    Math.round(26 * safe.scale),
    safe.width,
    1,
    `/scenes/${scene.id}/content/heading`,
  );
  out.push({
    id: `${scene.id}:heading`,
    kind: 'text',
    z: 210,
    x: safe.x,
    y: safe.y + Math.round(12 * safe.scale),
    maxWidth: safe.width,
    text: content.heading,
    fontSize: headingSize,
    align: 'center',
    color: '#f8fafc',
    weight: 'bold',
  });

  const gap = Math.round(48 * safe.scale);
  const colW = Math.round((safe.width - gap) / 2);
  const colY = safe.y + Math.round(130 * safe.scale);
  const colH = Math.round(safe.height * 0.62);

  content.items.forEach((item, idx) => {
    const colX = safe.x + idx * (colW + gap);
    out.push({
      id: `${scene.id}:col:${idx}`,
      kind: 'rect',
      z: 20,
      x: colX,
      y: colY,
      width: colW,
      height: colH,
      fill: '#0f172a',
      stroke: idx === 0 ? '#38bdf8' : '#2dd4bf',
      radius: Math.round(16 * safe.scale),
    });
    out.push({
      id: `${scene.id}:col:${idx}:label`,
      kind: 'text',
      z: 211,
      x: colX + Math.round(32 * safe.scale),
      y: colY + Math.round(48 * safe.scale),
      maxWidth: colW - Math.round(64 * safe.scale),
      text: item.label,
      fontSize: Math.round(36 * safe.scale),
      align: 'center',
      color: '#cbd5e1',
      weight: 'bold',
    });
    out.push({
      id: `${scene.id}:col:${idx}:value`,
      kind: 'text',
      z: 212,
      x: colX + Math.round(32 * safe.scale),
      y: colY + Math.round(colH * 0.42),
      maxWidth: colW - Math.round(64 * safe.scale),
      text: `${item.value} ${item.unit}`,
      fontSize: Math.round(64 * safe.scale),
      align: 'center',
      color: '#f8fafc',
      weight: 'bold',
    });
  });

  return out;
}

function expandChart(
  scene: SceneSource,
  content: ChartContent,
  profile: ProjectProfile,
): ScenePrimitive[] {
  const safe = computeSafeBox(profile.width, profile.height);
  const out = basePrimitives(scene, profile);
  const hasActor = scene.actors.length > 0;
  const chartLeft = hasActor ? safe.x + Math.round(safe.width * 0.34) : safe.x + Math.round(110 * safe.scale);
  const chartRight = safe.x + safe.width - Math.round(40 * safe.scale);
  const chartTop = safe.y + Math.round(150 * safe.scale);
  const chartBottom = safe.y + safe.height - Math.round(150 * safe.scale);
  const chartW = chartRight - chartLeft;
  const chartH = chartBottom - chartTop;

  const headingSize = fitTextFontSize(
    content.heading,
    Math.round(52 * safe.scale),
    Math.round(24 * safe.scale),
    chartW,
    1,
    `/scenes/${scene.id}/content/heading`,
  );
  out.push({
    id: `${scene.id}:heading`,
    kind: 'text',
    z: 210,
    x: chartLeft,
    y: safe.y + Math.round(16 * safe.scale),
    maxWidth: chartW,
    text: content.heading,
    fontSize: headingSize,
    align: 'left',
    color: '#f8fafc',
    weight: 'bold',
  });
  out.push({
    id: `${scene.id}:axis:label`,
    kind: 'text',
    z: 210,
    x: chartLeft,
    y: safe.y + Math.round(86 * safe.scale),
    maxWidth: chartW,
    text: `${content.yLabel} (${content.unit})`,
    fontSize: Math.round(24 * safe.scale),
    align: 'left',
    color: '#94a3b8',
    weight: 'normal',
  });

  // Zero baseline for bars; signed values supported.
  const minVal = Math.min(0, ...content.series.map((s) => s.value));
  const maxVal = Math.max(0, ...content.series.map((s) => s.value));
  const span = Math.max(1, maxVal - minVal);
  const zeroY = Math.round(chartTop + (maxVal / span) * chartH);

  // Baseline axis
  out.push({
    id: `${scene.id}:axis:x`,
    kind: 'line',
    z: 30,
    x1: chartLeft,
    y1: zeroY,
    x2: chartRight,
    y2: zeroY,
    stroke: '#64748b',
    strokeWidth: Math.max(2, Math.round(3 * safe.scale)),
  });
  out.push({
    id: `${scene.id}:axis:y`,
    kind: 'line',
    z: 30,
    x1: chartLeft,
    y1: chartTop,
    x2: chartLeft,
    y2: chartBottom,
    stroke: '#64748b',
    strokeWidth: Math.max(2, Math.round(3 * safe.scale)),
  });

  const count = content.series.length;
  const slotW = chartW / Math.max(1, count);

  if (content.chartType === 'bar') {
    const barW = Math.min(Math.round(220 * safe.scale), Math.round(slotW * 0.54));
    content.series.forEach((pt, idx) => {
      const cx = chartLeft + slotW * idx + slotW * 0.5;
      const valY = Math.round(chartTop + ((maxVal - pt.value) / span) * chartH);
      const barY = Math.min(zeroY, valY);
      const barH = Math.max(2, Math.abs(zeroY - valY));

      out.push({
        id: `${scene.id}:bar:${idx}`,
        kind: 'rect',
        z: 40,
        x: Math.round(cx - barW / 2),
        y: barY,
        width: barW,
        height: barH,
        fill: pt.value >= 0 ? '#38bdf8' : '#f87171',
        radius: Math.round(6 * safe.scale),
      });
      out.push({
        id: `${scene.id}:bar:${idx}:label`,
        kind: 'text',
        z: 211,
        x: Math.round(cx - slotW * 0.45),
        y: chartBottom + Math.round(18 * safe.scale),
        maxWidth: Math.round(slotW * 0.9),
        text: pt.label,
        fontSize: Math.round(26 * safe.scale),
        align: 'center',
        color: '#e2e8f0',
        weight: 'bold',
      });
      out.push({
        id: `${scene.id}:bar:${idx}:value`,
        kind: 'text',
        z: 212,
        x: Math.round(cx - slotW * 0.45),
        y: pt.value >= 0 ? barY - Math.round(36 * safe.scale) : barY + barH + Math.round(8 * safe.scale),
        maxWidth: Math.round(slotW * 0.9),
        text: `${pt.value}`,
        fontSize: Math.round(24 * safe.scale),
        align: 'center',
        color: '#f8fafc',
        weight: 'bold',
      });
    });
  } else {
    // Line chart in strict category order
    const coords = content.series.map((pt, idx) => ({
      x: Math.round(chartLeft + slotW * idx + slotW * 0.5),
      y: Math.round(chartTop + ((maxVal - pt.value) / span) * chartH),
      pt,
    }));
    for (let i = 0; i < coords.length - 1; i++) {
      const a = coords[i];
      const b = coords[i + 1];
      if (a === undefined || b === undefined) continue;
      out.push({
        id: `${scene.id}:line:${i}`,
        kind: 'line',
        z: 40,
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        stroke: '#38bdf8',
        strokeWidth: Math.max(3, Math.round(5 * safe.scale)),
      });
    }
    coords.forEach((c, idx) => {
      out.push({
        id: `${scene.id}:point:${idx}`,
        kind: 'circle',
        z: 41,
        cx: c.x,
        cy: c.y,
        radius: Math.max(6, Math.round(10 * safe.scale)),
        fill: '#f8fafc',
        stroke: '#38bdf8',
      });
      out.push({
        id: `${scene.id}:point:${idx}:label`,
        kind: 'text',
        z: 211,
        x: Math.round(c.x - slotW * 0.45),
        y: chartBottom + Math.round(18 * safe.scale),
        maxWidth: Math.round(slotW * 0.9),
        text: c.pt.label,
        fontSize: Math.round(24 * safe.scale),
        align: 'center',
        color: '#e2e8f0',
        weight: 'bold',
      });
    });
  }

  return out;
}

function expandDiagram(
  scene: SceneSource,
  content: DiagramContent,
  profile: ProjectProfile,
): ScenePrimitive[] {
  const safe = computeSafeBox(profile.width, profile.height);
  const out = basePrimitives(scene, profile);
  const headingSize = fitTextFontSize(
    content.heading,
    Math.round(50 * safe.scale),
    Math.round(24 * safe.scale),
    safe.width,
    1,
    `/scenes/${scene.id}/content/heading`,
  );
  out.push({
    id: `${scene.id}:heading`,
    kind: 'text',
    z: 210,
    x: safe.x,
    y: safe.y + Math.round(12 * safe.scale),
    maxWidth: safe.width,
    text: content.heading,
    fontSize: headingSize,
    align: 'center',
    color: '#f8fafc',
    weight: 'bold',
  });

  const nodeCount = content.nodes.length;
  if (nodeCount > 12) {
    throw new TemplateOverflowError(
      `Diagram has ${nodeCount} nodes; maximum supported by fixed-grid layout is 12.`,
      `/scenes/${scene.id}/content/nodes`,
    );
  }

  const cols = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(nodeCount))));
  const rows = Math.max(1, Math.ceil(nodeCount / cols));
  const areaTop = safe.y + Math.round(130 * safe.scale);
  const areaH = safe.height - Math.round(180 * safe.scale);
  const cellW = safe.width / cols;
  const cellH = areaH / rows;
  const boxW = Math.min(Math.round(300 * safe.scale), Math.round(cellW * 0.72));
  const boxH = Math.min(Math.round(120 * safe.scale), Math.round(cellH * 0.56));

  const positions = new Map<string, { cx: number; cy: number }>();
  content.nodes.forEach((node, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cx = Math.round(safe.x + col * cellW + cellW * 0.5);
    const cy = Math.round(areaTop + row * cellH + cellH * 0.5);
    positions.set(node.id, { cx, cy });

    const labelSize = fitTextFontSize(
      node.label,
      Math.round(28 * safe.scale),
      Math.round(16 * safe.scale),
      boxW - Math.round(24 * safe.scale),
      2,
      `/scenes/${scene.id}/content/nodes/${idx}/label`,
    );

    out.push({
      id: `${scene.id}:node:${node.id}`,
      kind: 'rect',
      z: 40,
      x: Math.round(cx - boxW / 2),
      y: Math.round(cy - boxH / 2),
      width: boxW,
      height: boxH,
      fill: '#0f172a',
      stroke: '#38bdf8',
      radius: Math.round(12 * safe.scale),
    });
    out.push({
      id: `${scene.id}:node:${node.id}:label`,
      kind: 'text',
      z: 211,
      x: Math.round(cx - boxW / 2 + 12 * safe.scale),
      y: Math.round(cy - labelSize * 0.65),
      maxWidth: boxW - Math.round(24 * safe.scale),
      text: node.label,
      fontSize: labelSize,
      align: 'center',
      color: '#f8fafc',
      weight: 'bold',
    });
  });

  content.edges.forEach((edge, idx) => {
    const from = positions.get(edge.from);
    const to = positions.get(edge.to);
    if (from === undefined || to === undefined) {
      throw new TemplateOverflowError(
        `Diagram edge references missing node ("${edge.from}" -> "${edge.to}").`,
        `/scenes/${scene.id}/content/edges/${idx}`,
      );
    }
    out.push({
      id: `${scene.id}:edge:${idx}`,
      kind: 'line',
      z: 35,
      x1: from.cx,
      y1: from.cy,
      x2: to.cx,
      y2: to.cy,
      stroke: '#64748b',
      strokeWidth: Math.max(2, Math.round(3 * safe.scale)),
    });
  });

  return out;
}

/**
 * Pure dispatcher expanding all 6 trusted templates per docs/DSL.md §2 & BR-M2-006.
 */
export function expandSceneTemplate(
  scene: SceneSource,
  profile: ProjectProfile,
): readonly ScenePrimitive[] {
  switch (scene.template) {
    case 'presenter':
      return expandPresenter(scene, profile);
    case 'dialogue':
      return expandDialogue(scene, profile);
    case 'title':
      return expandTitle(scene, profile);
    case 'comparison':
      if (scene.content.kind !== 'comparison') {
        throw new TemplateOverflowError('Mismatched comparison content.', `/scenes/${scene.id}/content`);
      }
      return expandComparison(scene, scene.content, profile);
    case 'chart':
      if (scene.content.kind !== 'chart') {
        throw new TemplateOverflowError('Mismatched chart content.', `/scenes/${scene.id}/content`);
      }
      return expandChart(scene, scene.content, profile);
    case 'diagram':
      if (scene.content.kind !== 'diagram') {
        throw new TemplateOverflowError('Mismatched diagram content.', `/scenes/${scene.id}/content`);
      }
      return expandDiagram(scene, scene.content, profile);
  }
}

export { TEMPLATE_EXPANDER_VERSION };
export * from './explainer.js';
export * from './director.js';
