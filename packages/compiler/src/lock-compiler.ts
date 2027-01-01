import { directNarration, phraseCaptions } from './narration.js';
import { planAudio } from './audio.js';
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import type { CatalogRegistry } from '@video-ai-engine/catalog';
import {
  canonicalJsonStringify,
  LOCK_SCHEMA_VERSION,
  validateProjectLockSchema,
  validateProjectSchema,
  type Fps,
  type FrozenSpeech,
  type LockedActorRecord,
  type LockedAssetRecord,
  type LockedCaptionSpan,
  type LockedMouthKey,
  type LockedSceneRecord,
  type LockedSpeechRecord,
  type ProjectLock,
  type ProjectSource,
  type ValidationReport,
} from '@video-ai-engine/contracts';
import { scheduleMouthStates } from '@video-ai-engine/rig';
import {
  expandSceneTemplate,
  TEMPLATE_EXPANDER_VERSION,
  TemplateOverflowError,
} from '@video-ai-engine/templates';
import { frameToSampleFloor, groupWordsIntoCaptions } from '@video-ai-engine/timeline';
import { validateProjectSemantics } from './semantic.js';

export const LOCK_COMPILER_VERSION = '1.0.0' as const;

export class LockCompilationError extends Error {
  readonly report: ValidationReport;
  constructor(message: string, report: ValidationReport) {
    super(message);
    this.name = 'LockCompilationError';
    this.report = report;
  }
}

function sha256Hex(canonicalUtf8: string): string {
  return createHash('sha256').update(canonicalUtf8, 'utf8').digest('hex');
}

function buildCaptionSpans(
  clipStartFrame: number,
  clipEndFrame: number,
  fps: Fps,
  speech: FrozenSpeech | undefined,
  fallbackText: string,
): LockedCaptionSpan[] {
  return groupWordsIntoCaptions(clipStartFrame, clipEndFrame, fps, speech, fallbackText);
}

function mergeMouthSchedules(schedules: readonly (readonly LockedMouthKey[])[]): LockedMouthKey[] {
  const byFrame = new Map<number, LockedMouthKey>();
  byFrame.set(0, { frame: 0, mouth: 'rest' });
  for (const sched of schedules) {
    for (const k of sched) {
      if (k.frame === 0 && byFrame.size > 1) continue;
      byFrame.set(k.frame, k);
    }
  }
  const ordered = [...byFrame.values()].sort((a, b) => a.frame - b.frame);
  const compact: LockedMouthKey[] = [];
  for (const k of ordered) {
    const prev = compact[compact.length - 1];
    if (prev === undefined || prev.mouth !== k.mouth) {
      compact.push(k);
    }
  }
  return compact;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.freeze(value);
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      deepFreeze(record[key]);
    }
  }
  return value;
}

/**
 * Compiles a validated ProjectSource into a canonical, immutable ProjectLock (BR-M2-007).
 * Replaces the provisional M1 expander with all 6 templates, frozen asset/speech hashes,
 * and deterministic mouth/caption schedules.
 */
export function compileProjectLock(
  project: ProjectSource,
  registry: CatalogRegistry,
  preparedSpeech: Readonly<Record<string, FrozenSpeech>> = {},
): ProjectLock {
  const schemaReport = validateProjectSchema(project);
  if (!schemaReport.valid) {
    throw new LockCompilationError('Project source failed schema validation.', schemaReport);
  }

  const semanticReport = validateProjectSemantics(project, registry, {
    preparedSpeech,
    requireCommercialVideo: true,
  });
  if (!semanticReport.valid) {
    throw new LockCompilationError('Project source failed semantic validation.', semanticReport);
  }

  const assetMap = new Map<string, LockedAssetRecord>();
  const registerAsset = (ref: string): void => {
    if (assetMap.has(ref)) return;
    const entry = registry.resolve(ref);
    if (!entry) {
      throw new LockCompilationError(`Unresolved asset "${ref}".`, {
        valid: false,
        errors: [
          {
            code: 'UNKNOWN_ASSET',
            message: `Exact asset "${ref}" not found in catalog.`,
          },
        ],
        warnings: [],
      });
    }
    let fileBytes = 0;
    if (entry.distFilePath !== undefined) {
      try {
        fileBytes = statSync(entry.distFilePath).size;
      } catch {
        fileBytes = 0;
      }
    }
    assetMap.set(ref, {
      ref: entry.ref,
      kind: entry.asset.kind,
      sha256: entry.sha256 ?? '0'.repeat(64),
      bytes: fileBytes,
      rightsId: entry.asset.rightsId,
      ...(entry.asset.skeleton !== undefined ? { skeleton: entry.asset.skeleton } : {}),
    });
  };

  const speechRecords: LockedSpeechRecord[] = [];
  const scenes: LockedSceneRecord[] = [];
  let cursor = 0;

  for (const scene of project.scenes) {
    registerAsset(scene.background);
    const props = scene.props?.map(prop => {
      registerAsset(prop.asset);
      const asset = registry.resolve(prop.asset)?.asset;
      if (!asset?.bounds || !asset.anchor) throw new Error('Missing geometry for ' + prop.asset);
      return structuredClone({ ...prop, bounds: asset.bounds, anchor: asset.anchor });
    });
    registerAsset(scene.camera.preset);
    for (const actor of scene.actors) registerAsset(actor.asset);
    for (const motion of scene.motions) registerAsset(motion.preset);

    let primitives;
    try {
      primitives = expandSceneTemplate(scene, project.profile);
    } catch (err: unknown) {
      if (err instanceof TemplateOverflowError) {
        throw new LockCompilationError(err.message, {
          valid: false,
          errors: [
            {
              code: 'TEMPLATE_OVERFLOW',
              path: err.path,
              sceneId: scene.id,
              message: err.message,
            },
          ],
          warnings: [],
        });
      }
      throw err;
    }

    const actorMouthSchedules = new Map<string, LockedMouthKey[][]>();
    const captions: LockedCaptionSpan[] = [];

    for (let spi = 0; spi < scene.speech.length; spi++) {
      const sp = scene.speech[spi];
      if (sp === undefined) continue;
      const key = `${scene.id}:${spi}`;
      const frozen = preparedSpeech[key];
      const clipEnd = sp.startFrame + sp.durationFrames;

      if (frozen !== undefined) {
        speechRecords.push({
          key,
          sceneId: scene.id,
          actorId: sp.actor,
          voice: sp.voice,
          locale: sp.locale,
          lipSync: sp.lipSync,
          startFrame: sp.startFrame,
          durationFrames: sp.durationFrames,
          pcmHash: frozen.pcmHash,
          sampleRate: frozen.sampleRate,
          channels: frozen.channels,
          sampleCount: frozen.sampleCount,
          words: frozen.words,
          visemes: frozen.visemes,
        });

        const sched = scheduleMouthStates(
          sp.startFrame,
          project.profile.fps,
          clipEnd,
          frozen.visemes,
        );
        const list = actorMouthSchedules.get(sp.actor) ?? [];
        list.push(sched);
        actorMouthSchedules.set(sp.actor, list);
      }

      captions.push(...buildCaptionSpans(sp.startFrame, clipEnd, project.profile.fps, frozen, sp.text));
    }

    const actors: LockedActorRecord[] = [...scene.actors]
      .sort((a, b) => a.z - b.z || a.id.localeCompare(b.id))
      .map((a) => ({
        id: a.id,
        assetRef: a.asset,
        x: a.position[0],
        y: a.position[1],
        scale: a.scale,
        z: a.z,
        motions: scene.motions
          .filter((m) => m.actor === a.id)
          .sort((x, y) => x.startFrame - y.startFrame)
          .map((m) => ({
            preset: m.preset,
            startFrame: m.startFrame,
            durationFrames: m.durationFrames,
          })),
        expressions: scene.expressions
          .filter((e) => e.actor === a.id)
          .sort((x, y) => x.startFrame - y.startFrame)
          .map((e) => ({
            expression: e.expression,
            startFrame: e.startFrame,
            durationFrames: e.durationFrames,
          })),
        mouthSchedule: mergeMouthSchedules(actorMouthSchedules.get(a.id) ?? []),
      }));

    scenes.push(directNarration({
      id: scene.id,
      template: scene.template,
      globalStartFrame: cursor,
      durationFrames: scene.durationFrames,
      backgroundRef: scene.background,
      ...(props?.length ? { props } : {}),
      transition: {
        kind: scene.transition.kind,
        durationFrames: scene.transition.durationFrames,
      },
      camera: {
        preset: scene.camera.preset,
        startFrame: scene.camera.startFrame,
        durationFrames: scene.camera.durationFrames,
        from: { center: [scene.camera.from.center[0], scene.camera.from.center[1]], zoom: scene.camera.from.zoom },
        to: { center: [scene.camera.to.center[0], scene.camera.to.center[1]], zoom: scene.camera.to.zoom },
      },
      primitives,
      actors,
      captions: captions.flatMap(c=>phraseCaptions(c,project.profile.fps)),
    },scene,project.profile.fps,preparedSpeech));

    cursor += scene.durationFrames;
  }

  const audio = planAudio(project);
  for (const cue of audio) registerAsset(cue.asset);
  const assets = [...assetMap.values()].sort((a, b) => a.ref.localeCompare(b.ref));
  const sortedSpeech = [...speechRecords].sort((a, b) => a.key.localeCompare(b.key));
  const totalSamples = frameToSampleFloor(cursor, project.profile.fps);
  const sourceHash = sha256Hex(canonicalJsonStringify(project));

  const body = {
    version: LOCK_SCHEMA_VERSION,
    sourceHash,
    compilerVersion: LOCK_COMPILER_VERSION,
    templateVersion: TEMPLATE_EXPANDER_VERSION,
    projectId: project.id,
    seed: project.seed,
    profile: {
      width: project.profile.width,
      height: project.profile.height,
      fps: project.profile.fps,
    },
    totalFrames: cursor,
    totalSamples,
    assets,
    ...(audio.length ? { audio } : {}),
    speech: sortedSpeech,
    scenes,
  };

  const lockHash = sha256Hex(canonicalJsonStringify(body));
  const lock: ProjectLock = { ...body, lockHash };

  const lockValidation = validateProjectLockSchema(lock);
  if (!lockValidation.valid) {
    throw new LockCompilationError('Compiled lock failed lock schema validation.', lockValidation);
  }

  return deepFreeze(lock);
}

/**
 * Verifies an immutable lock file: checks schema, supported version, and canonical SHA-256 hash.
 * Traces to BR-M2-007.
 */
export function verifyProjectLock(input: unknown): ValidationReport {
  const schemaReport = validateProjectLockSchema(input);
  if (!schemaReport.valid) {
    return schemaReport;
  }
  const lock = input as ProjectLock;
  const audioRefs = new Set(lock.assets.filter(a => a.kind === 'audio').map(a => a.ref));
  for (const cue of lock.audio ?? []) {
    if (!audioRefs.has(cue.asset) || cue.startFrame + cue.durationFrames > lock.totalFrames) {
      return { valid: false, warnings: [], errors: [{
        code: 'INTEGRITY_FAILED', path: '/audio', message: 'Invalid locked audio reference or timing.',
      }] };
    }
  }
  const propRefs = new Set(lock.assets.filter(a => a.kind === 'prop').map(a => a.ref));
  for (const [i, scene] of lock.scenes.entries()) {
    const ids = new Set(scene.actors.map(a => a.id));
    for (const [j, prop] of (scene.props ?? []).entries()) {
      const keys = prop.keyframes ?? [];
      if (!propRefs.has(prop.asset) || ids.has(prop.id) || keys.some((key, k) =>
        key.frame >= scene.durationFrames || key.frame <= (keys[k - 1]?.frame ?? 0))) {
        return { valid: false, warnings: [], errors: [{
          code: 'INTEGRITY_FAILED', path: `/scenes/${i}/props/${j}`,
          message: 'Invalid locked prop reference, instance ID or keyframe timing.',
        }] };
      }
      ids.add(prop.id);
    }
  }
  const { lockHash, ...body } = lock;
  const recomputed = sha256Hex(canonicalJsonStringify(body));
  if (recomputed !== lockHash) {
    return {
      valid: false,
      errors: [
        {
          code: 'INTEGRITY_FAILED',
          path: '/lockHash',
          message: `Lock hash mismatch: expected "${recomputed}", found "${lockHash}".`,
          hint: 'Re-compile the lock file with `video lock`; mutated locks are rejected.',
        },
      ],
      warnings: [],
    };
  }
  return { valid: true, errors: [], warnings: [] };
}
