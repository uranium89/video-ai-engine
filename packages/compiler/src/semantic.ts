import { planAudio } from './audio.js';
import {
  sortDiagnostics,
  type EngineDiagnostic,
  type FrozenSpeech,
  type ProjectSource,
  type ValidationReport,
} from '@video-ai-engine/contracts';
import type { CatalogRegistry } from '@video-ai-engine/catalog';
import { getPresenterMotion } from '@video-ai-engine/rig';
import { frameToSampleFloor } from '@video-ai-engine/timeline';

export const MAX_TOTAL_DURATION_SECONDS = 30 * 60; // 30 minutes per docs/DSL.md §3
export const MAX_NODE_BUDGET = 10_000; // per docs/ARCHITECTURE.md §9

export interface SemanticValidationOptions {
  readonly requireCommercialVideo?: boolean;
  readonly allowedVoices?: readonly string[];
  /** Keyed by `${sceneId}:${speechIndex}` */
  readonly preparedSpeech?: Readonly<Record<string, FrozenSpeech>>;
  readonly maxNodes?: number;
}

interface SweepInterval {
  readonly startFrame: number;
  readonly endFrame: number;
  readonly sourceIndex: number;
  readonly path: string;
  readonly label: string;
}

function sweepOverlaps(
  intervals: readonly SweepInterval[],
  sceneId: string,
  channel: string,
  errors: EngineDiagnostic[],
): void {
  const sorted = [...intervals].sort((a, b) => {
    if (a.startFrame !== b.startFrame) return a.startFrame - b.startFrame;
    return a.sourceIndex - b.sourceIndex;
  });

  let activeMaxEnd = -1;
  let activeLabel = '';
  for (const item of sorted) {
    if (item.startFrame < activeMaxEnd) {
      errors.push({
        code: 'TRACK_OVERLAP',
        path: item.path,
        sceneId,
        frame: item.startFrame,
        message: `Overlapping ${channel} interval (${item.label} overlaps ${activeLabel} before frame ${activeMaxEnd}).`,
        hint: `Ensure half-open [startFrame, startFrame + durationFrames) ranges do not overlap.`,
      });
    }
    if (item.endFrame > activeMaxEnd) {
      activeMaxEnd = item.endFrame;
      activeLabel = item.label;
    }
  }
}

/**
 * Semantic validator with interval sweep enforcing BR-M1-004 and BR-M1-005.
 */
export function validateProjectSemantics(
  project: ProjectSource,
  registry: CatalogRegistry,
  options: SemanticValidationOptions = {},
): ValidationReport {
  const errors: EngineDiagnostic[] = [];
  const warnings: EngineDiagnostic[] = [];
  const requireCommercial = options.requireCommercialVideo ?? true;
  const maxNodes = options.maxNodes ?? MAX_NODE_BUDGET;
  const allowedVoiceSet =
    options.allowedVoices !== undefined ? new Set(options.allowedVoices) : null;

  const { width, height, fps } = project.profile;

  // Profile aspect ratio check (16:9 MVP with minor integer rounding tolerance).
  if (Math.abs(width * 9 - height * 16) > 16) {
    errors.push({
      code: 'TEMPLATE_OVERFLOW',
      path: '/profile',
      message: `Profile ${width}x${height} is outside 16:9 MVP aspect ratio.`,
      hint: 'Use a 16:9 resolution such as 1920x1080 or 1280x720.',
    });
  }

  let totalFrames = 0;
  let estimatedNodes = 0;
  const seenSceneIds = new Set<string>();

  for (let si = 0; si < project.scenes.length; si++) {
    const scene = project.scenes[si];
    if (scene === undefined) continue;
    const sPath = `/scenes/${si}`;
    totalFrames += scene.durationFrames;
    estimatedNodes += 2 + scene.actors.length * 4 + (scene.props?.length ?? 0);

    if (seenSceneIds.has(scene.id)) {
      errors.push({
        code: 'DUPLICATE_ID',
        path: `${sPath}/id`,
        sceneId: scene.id,
        message: `Duplicate scene id "${scene.id}".`,
      });
    }
    seenSceneIds.add(scene.id);

    // Transition checks
    if (si === 0) {
      if (scene.transition.kind !== 'cut' || scene.transition.durationFrames !== 0) {
        errors.push({
          code: 'RANGE_INVALID',
          path: `${sPath}/transition`,
          sceneId: scene.id,
          frame: 0,
          message: 'First scene must use transition kind "cut" with durationFrames 0.',
        });
      }
    } else if (scene.transition.durationFrames > scene.durationFrames) {
      errors.push({
        code: 'RANGE_INVALID',
        path: `${sPath}/transition/durationFrames`,
        sceneId: scene.id,
        message: `Transition duration ${scene.transition.durationFrames} exceeds scene duration ${scene.durationFrames}.`,
      });
    }

    // Camera range checks
    const camEnd = scene.camera.startFrame + scene.camera.durationFrames;
    if (camEnd > scene.durationFrames) {
      errors.push({
        code: 'RANGE_INVALID',
        path: `${sPath}/camera`,
        sceneId: scene.id,
        message: `Camera interval [${scene.camera.startFrame}, ${camEnd}) exceeds scene duration ${scene.durationFrames}.`,
      });
    }
    const camEntry = registry.resolve(scene.camera.preset);
    if (!camEntry) {
      errors.push({
        code: 'UNKNOWN_ASSET',
        path: `${sPath}/camera/preset`,
        sceneId: scene.id,
        message: `Unknown camera preset "${scene.camera.preset}".`,
        hint: 'Run video assets list --kind effect --json',
      });
    } else if (requireCommercial && !camEntry.rights.commercialVideo) {
      errors.push({
        code: 'RIGHTS_DENIED',
        path: `${sPath}/camera/preset`,
        sceneId: scene.id,
        message: `Camera preset "${scene.camera.preset}" lacks commercialVideo rights.`,
      });
    }

    // Background asset checks
    const bgEntry = registry.resolve(scene.background);
    if (!bgEntry) {
      errors.push({
        code: 'UNKNOWN_ASSET',
        path: `${sPath}/background`,
        sceneId: scene.id,
        message: `Unknown background asset "${scene.background}".`,
        hint: 'Run video assets list --kind background --json',
      });
    } else {
      if (bgEntry.asset.kind !== 'background') {
        errors.push({
          code: 'RIG_INCOMPATIBLE',
          path: `${sPath}/background`,
          sceneId: scene.id,
          message: `Asset "${scene.background}" has kind "${bgEntry.asset.kind}", expected "background".`,
        });
      }
      if (requireCommercial && !bgEntry.rights.commercialVideo) {
        errors.push({
          code: 'RIGHTS_DENIED',
          path: `${sPath}/background`,
          sceneId: scene.id,
          message: `Background "${scene.background}" lacks commercialVideo rights.`,
        });
      }
    }

    const instanceIds = new Set(scene.actors.map(actor => actor.id));
    for (const [index, prop] of (scene.props ?? []).entries()) {
      const path = `${sPath}/props/${index}`;
      const sceneId = scene.id;
      if (instanceIds.has(prop.id)) {
        errors.push({ code: 'DUPLICATE_ID', sceneId, path: path + '/id',
          message: `Duplicate instance "${prop.id}".` });
      }
      instanceIds.add(prop.id);
      const entry = registry.resolve(prop.asset);
      if (!entry) {
        errors.push({ code: 'UNKNOWN_ASSET', sceneId, path: path + '/asset',
          message: `Unknown prop "${prop.asset}".` });
      } else if (entry.asset.kind !== 'prop' || !entry.asset.bounds || !entry.asset.anchor) {
        errors.push({ code: 'RIG_INCOMPATIBLE', sceneId, path: path + '/asset',
          message: `Expected a prop with bounds and anchor, got "${prop.asset}".` });
      } else if (requireCommercial && !entry.rights.commercialVideo) {
        errors.push({ code: 'RIGHTS_DENIED', sceneId, path: path + '/asset',
          message: `Prop "${prop.asset}" lacks commercialVideo rights.` });
      }
      let previous = 0;
      for (const [i, key] of (prop.keyframes ?? []).entries()) {
        if (key.frame <= previous || key.frame >= scene.durationFrames) {
          errors.push({ code: 'RANGE_INVALID', sceneId, path: `${path}/keyframes/${i}/frame`,
            message: 'Prop keys must increase after frame zero and stay inside the scene.' });
        }
        previous = key.frame;
      }
    }

    // Actors
    const actorSkeletonMap = new Map<string, string | undefined>();
    const cutoutActors = new Set<string>();
    const seenActorIds = new Set<string>();
    for (let ai = 0; ai < scene.actors.length; ai++) {
      const actor = scene.actors[ai];
      if (actor === undefined) continue;
      const aPath = `${sPath}/actors/${ai}`;

      if (seenActorIds.has(actor.id)) {
        errors.push({
          code: 'DUPLICATE_ID',
          path: `${aPath}/id`,
          sceneId: scene.id,
          message: `Duplicate actor id "${actor.id}" in scene "${scene.id}".`,
        });
      }
      seenActorIds.add(actor.id);

      const entry = registry.resolve(actor.asset);
      if (!entry) {
        errors.push({
          code: 'UNKNOWN_ASSET',
          path: `${aPath}/asset`,
          sceneId: scene.id,
          message: `Unknown character asset "${actor.asset}".`,
          hint: 'Run video assets list --kind character --json',
        });
        actorSkeletonMap.set(actor.id, undefined);
      } else {
        if (entry.asset.kind !== 'character') {
          errors.push({
            code: 'RIG_INCOMPATIBLE',
            path: `${aPath}/asset`,
            sceneId: scene.id,
            message: `Asset "${actor.asset}" has kind "${entry.asset.kind}", expected "character".`,
          });
        }
        if (requireCommercial && !entry.rights.commercialVideo) {
          errors.push({
            code: 'RIGHTS_DENIED',
            path: `${aPath}/asset`,
            sceneId: scene.id,
            message: `Actor asset "${actor.asset}" lacks commercialVideo rights.`,
          });
        }
        actorSkeletonMap.set(actor.id, entry.asset.skeleton);
        if (entry.asset.tags.includes('cutout-v1')) cutoutActors.add(actor.id);
      }

      // MVP requires initial actor anchor within frame bounds.
      const [ax, ay] = actor.position;
      if (ax < 0 || ax > width || ay < 0 || ay > height) {
        errors.push({
          code: 'TEMPLATE_OVERFLOW',
          path: `${aPath}/position`,
          sceneId: scene.id,
          message: `Actor "${actor.id}" position [${ax}, ${ay}] is outside frame bounds ${width}x${height}.`,
        });
      }
    }

    // Motions: target, preset, skeleton compatibility, bounds, non-overlap per actor.
    const motionsByActor = new Map<string, SweepInterval[]>();
    for (let mi = 0; mi < scene.motions.length; mi++) {
      const m = scene.motions[mi];
      if (m === undefined) continue;
      const mPath = `${sPath}/motions/${mi}`;
      const end = m.startFrame + m.durationFrames;

      if (!seenActorIds.has(m.actor)) {
        errors.push({
          code: 'UNKNOWN_TARGET',
          path: `${mPath}/actor`,
          sceneId: scene.id,
          message: `Motion targets unknown actor "${m.actor}".`,
        });
      }

      const preset = registry.resolve(m.preset);
      if (!preset) {
        errors.push({
          code: 'UNKNOWN_ASSET',
          path: `${mPath}/preset`,
          sceneId: scene.id,
          message: `Unknown motion preset "${m.preset}".`,
          hint: 'Run video assets list --kind motion --json',
        });
      } else {
        if (preset.asset.kind !== 'motion') {
          errors.push({
            code: 'RIG_INCOMPATIBLE',
            path: `${mPath}/preset`,
            sceneId: scene.id,
            message: `Asset "${m.preset}" has kind "${preset.asset.kind}", expected "motion".`,
          });
        }
        const actorSkel = actorSkeletonMap.get(m.actor);
        if (cutoutActors.has(m.actor) && !getPresenterMotion(m.preset)) {
          errors.push({
            code: 'RIG_INCOMPATIBLE',
            path: `${mPath}/preset`,
            sceneId: scene.id,
            message: `No presenter animation is available for "${m.preset}".`,
          });
        }
        if (
          actorSkel !== undefined &&
          preset.asset.skeleton !== undefined &&
          preset.asset.skeleton !== actorSkel
        ) {
          errors.push({
            code: 'RIG_INCOMPATIBLE',
            path: `${mPath}/preset`,
            sceneId: scene.id,
            message: `Motion skeleton "${preset.asset.skeleton}" is incompatible with actor skeleton "${actorSkel}".`,
          });
        }
        if (requireCommercial && !preset.rights.commercialVideo) {
          errors.push({
            code: 'RIGHTS_DENIED',
            path: `${mPath}/preset`,
            sceneId: scene.id,
            message: `Motion preset "${m.preset}" lacks commercialVideo rights.`,
          });
        }
      }

      if (end > scene.durationFrames) {
        errors.push({
          code: 'RANGE_INVALID',
          path: mPath,
          sceneId: scene.id,
          frame: m.startFrame,
          message: `Motion interval [${m.startFrame}, ${end}) exceeds scene duration ${scene.durationFrames}.`,
        });
      }

      const bucket = motionsByActor.get(m.actor) ?? [];
      bucket.push({
        startFrame: m.startFrame,
        endFrame: end,
        sourceIndex: mi,
        path: mPath,
        label: `motion[${mi}]`,
      });
      motionsByActor.set(m.actor, bucket);
    }
    for (const [actorId, list] of motionsByActor.entries()) {
      sweepOverlaps(list, scene.id, `motion(${actorId})`, errors);
    }

    // Expressions: target, bounds, non-overlap per actor.
    const exprsByActor = new Map<string, SweepInterval[]>();
    for (let ei = 0; ei < scene.expressions.length; ei++) {
      const expr = scene.expressions[ei];
      if (expr === undefined) continue;
      const ePath = `${sPath}/expressions/${ei}`;
      const end = expr.startFrame + expr.durationFrames;

      if (!seenActorIds.has(expr.actor)) {
        errors.push({
          code: 'UNKNOWN_TARGET',
          path: `${ePath}/actor`,
          sceneId: scene.id,
          message: `Expression targets unknown actor "${expr.actor}".`,
        });
      }
      if (end > scene.durationFrames) {
        errors.push({
          code: 'RANGE_INVALID',
          path: ePath,
          sceneId: scene.id,
          frame: expr.startFrame,
          message: `Expression interval [${expr.startFrame}, ${end}) exceeds scene duration ${scene.durationFrames}.`,
        });
      }

      const bucket = exprsByActor.get(expr.actor) ?? [];
      bucket.push({
        startFrame: expr.startFrame,
        endFrame: end,
        sourceIndex: ei,
        path: ePath,
        label: `expression[${ei}]`,
      });
      exprsByActor.set(expr.actor, bucket);
    }
    for (const [actorId, list] of exprsByActor.entries()) {
      sweepOverlaps(list, scene.id, `expression(${actorId})`, errors);
    }

    // Speech: target, voice allowlist, bounds, non-overlap scene-wide, prepared fit & visemes.
    const speechIntervals: SweepInterval[] = [];
    for (let spi = 0; spi < scene.speech.length; spi++) {
      const sp = scene.speech[spi];
      if (sp === undefined) continue;
      const spPath = `${sPath}/speech/${spi}`;
      const end = sp.startFrame + sp.durationFrames;

      if (!seenActorIds.has(sp.actor) && !(sp.actor === 'narrator' && !sp.lipSync)) {
        errors.push({
          code: 'UNKNOWN_TARGET',
          path: `${spPath}/actor`,
          sceneId: scene.id,
          message: `Speech targets unknown actor "${sp.actor}".`,
        });
      }
      if (allowedVoiceSet !== null && !allowedVoiceSet.has(sp.voice)) {
        errors.push({
          code: 'VOICE_UNSUPPORTED',
          path: `${spPath}/voice`,
          sceneId: scene.id,
          message: `Voice "${sp.voice}" is not in allowed voices list.`,
        });
      }
      if (end > scene.durationFrames) {
        errors.push({
          code: 'RANGE_INVALID',
          path: spPath,
          sceneId: scene.id,
          frame: sp.startFrame,
          message: `Speech interval [${sp.startFrame}, ${end}) exceeds scene duration ${scene.durationFrames}.`,
        });
      }

      const preparedKey = `${scene.id}:${spi}`;
      const frozen = options.preparedSpeech?.[preparedKey];
      if (frozen !== undefined) {
        const allocatedSamples =
          frameToSampleFloor(end, fps) - frameToSampleFloor(sp.startFrame, fps);
        if (frozen.sampleCount > allocatedSamples) {
          errors.push({
            code: 'SPEECH_OVERRUN',
            path: spPath,
            sceneId: scene.id,
            frame: sp.startFrame,
            message: `Prepared speech (${frozen.sampleCount} samples) exceeds allocated clip window (${allocatedSamples} samples).`,
            hint: 'Increase speech durationFrames or shorten text.',
          });
        }
        if (sp.lipSync && frozen.visemes.length === 0) {
          errors.push({
            code: 'VISEME_MISSING',
            path: spPath,
            sceneId: scene.id,
            frame: sp.startFrame,
            message: 'Speech requires lipSync=true but prepared speech has no viseme events.',
          });
        } else if (!sp.lipSync && frozen.visemes.length === 0) {
          warnings.push({
            code: 'VISEME_MISSING',
            path: spPath,
            sceneId: scene.id,
            frame: sp.startFrame,
            message: 'Optional lip sync degraded: no viseme events present.',
          });
        }
      }

      speechIntervals.push({
        startFrame: sp.startFrame,
        endFrame: end,
        sourceIndex: spi,
        path: spPath,
        label: `speech[${spi}]`,
      });
    }
    sweepOverlaps(speechIntervals, scene.id, 'speech', errors);

    // Template-specific content checks
    const content = scene.content;
    if (content.kind === 'comparison') {
      const [itemA, itemB] = content.items;
      if (itemA.unit !== itemB.unit) {
        errors.push({
          code: 'TEMPLATE_OVERFLOW',
          path: `${sPath}/content/items`,
          sceneId: scene.id,
          message: `Comparison items must share the same unit ("${itemA.unit}" vs "${itemB.unit}").`,
        });
      }
      estimatedNodes += 8;
    } else if (content.kind === 'chart') {
      const labels = new Set<string>();
      for (let pi = 0; pi < content.series.length; pi++) {
        const pt = content.series[pi];
        if (pt === undefined) continue;
        if (labels.has(pt.label)) {
          errors.push({
            code: 'DUPLICATE_ID',
            path: `${sPath}/content/series/${pi}/label`,
            sceneId: scene.id,
            message: `Duplicate chart series label "${pt.label}".`,
          });
        }
        labels.add(pt.label);
      }
      estimatedNodes += 6 + content.series.length * 2;
    } else if (content.kind === 'diagram') {
      const nodeIds = new Set<string>();
      for (let ni = 0; ni < content.nodes.length; ni++) {
        const n = content.nodes[ni];
        if (n === undefined) continue;
        if (nodeIds.has(n.id)) {
          errors.push({
            code: 'DUPLICATE_ID',
            path: `${sPath}/content/nodes/${ni}/id`,
            sceneId: scene.id,
            message: `Duplicate diagram node id "${n.id}".`,
          });
        }
        nodeIds.add(n.id);
      }
      for (let edgeI = 0; edgeI < content.edges.length; edgeI++) {
        const edge = content.edges[edgeI];
        if (edge === undefined) continue;
        if (!nodeIds.has(edge.from)) {
          errors.push({
            code: 'UNKNOWN_TARGET',
            path: `${sPath}/content/edges/${edgeI}/from`,
            sceneId: scene.id,
            message: `Diagram edge references unknown node "${edge.from}".`,
          });
        }
        if (!nodeIds.has(edge.to)) {
          errors.push({
            code: 'UNKNOWN_TARGET',
            path: `${sPath}/content/edges/${edgeI}/to`,
            sceneId: scene.id,
            message: `Diagram edge references unknown node "${edge.to}".`,
          });
        }
      }
      estimatedNodes += 4 + content.nodes.length * 2 + content.edges.length;
    }
  }

  for (const [i, cue] of planAudio(project).entries()) {
    const entry = registry.resolve(cue.asset);
    const path = '/audio/' + i;
    if (!entry || entry.asset.kind !== 'audio') {
      errors.push({ code: 'UNKNOWN_ASSET', path, message: 'Expected audio asset ' + cue.asset });
    } else if (!entry.distFilePath || !entry.sha256) {
      errors.push({ code: 'UNKNOWN_ASSET', path, message: 'Build the pack for ' + cue.asset + ' before locking.' });
    } else if (requireCommercial && !entry.rights.commercialVideo) {
      errors.push({ code: 'RIGHTS_DENIED', path, message: 'Audio rights denied for ' + cue.asset });
    }
    if (cue.durationFrames <= 0) {
      errors.push({ code: 'RANGE_INVALID', path, message: 'SFX must start inside its scene.' });
    }
  }

  // Max total duration check (30 min)
  const maxFrames = MAX_TOTAL_DURATION_SECONDS * fps;
  if (totalFrames > maxFrames) {
    errors.push({
      code: 'RESOURCE_LIMIT',
      path: '/scenes',
      message: `Total duration ${totalFrames} frames exceeds 30-minute limit (${maxFrames} frames at ${fps} fps).`,
    });
  }

  // Output node budget check
  if (estimatedNodes > maxNodes) {
    errors.push({
      code: 'RESOURCE_LIMIT',
      path: '/scenes',
      message: `Estimated node count ${estimatedNodes} exceeds limit ${maxNodes}.`,
    });
  }

  const sortedErrors = sortDiagnostics(errors);
  const sortedWarnings = sortDiagnostics(warnings);
  return {
    valid: sortedErrors.length === 0,
    errors: sortedErrors,
    warnings: sortedWarnings,
  };
}
