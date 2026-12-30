import { createHash } from 'node:crypto';
import type {
  ChartContent,
  Fps,
  FrozenSpeech,
  ProjectSource,
  TransitionKind,
} from '@video-ai-engine/contracts';
import type { CatalogRegistry } from '@video-ai-engine/catalog';
import { eventFrame, frameToSampleFloor } from '@video-ai-engine/timeline';

export interface ProvisionalActorPlan {
  readonly id: string;
  readonly assetRef: string;
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly z: number;
  readonly talkingRanges: readonly { readonly startFrame: number; readonly endFrame: number }[];
}

export interface ProvisionalCaptionSpan {
  readonly startFrame: number;
  readonly endFrame: number;
  readonly text: string;
}

export interface ProvisionalScenePlan {
  readonly id: string;
  readonly template: 'presenter' | 'chart';
  readonly globalStartFrame: number;
  readonly durationFrames: number;
  readonly backgroundRef: string;
  readonly transition: {
    readonly kind: TransitionKind;
    readonly durationFrames: number;
  };
  readonly heading: string;
  readonly body?: string;
  readonly actors: readonly ProvisionalActorPlan[];
  readonly chart?: ChartContent;
  readonly captions: readonly ProvisionalCaptionSpan[];
}

export interface ProvisionalCompiledSlice {
  readonly provisional: true;
  readonly compilerVersion: '0.1.0-m1-provisional';
  readonly contentHash: string;
  readonly projectId: string;
  readonly seed: number;
  readonly profile: {
    readonly width: number;
    readonly height: number;
    readonly fps: Fps;
  };
  readonly totalFrames: number;
  readonly assetFiles: Readonly<Record<string, string>>; // assetRef -> absolute local file path
  readonly scenes: readonly ProvisionalScenePlan[];
}

function canonicalSort(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalSort);
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = canonicalSort((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

function buildCaptionSpans(
  clipStartFrame: number,
  clipEndFrame: number,
  fps: Fps,
  speech: FrozenSpeech | undefined,
  fallbackText: string,
): ProvisionalCaptionSpan[] {
  if (speech === undefined || speech.words.length === 0) {
    return [{ startFrame: clipStartFrame, endFrame: clipEndFrame, text: fallbackText }];
  }
  const groupSize = 5;
  const spans: ProvisionalCaptionSpan[] = [];
  for (let i = 0; i < speech.words.length; i += groupSize) {
    const group = speech.words.slice(i, i + groupSize);
    const first = group[0];
    const last = group[group.length - 1];
    if (first === undefined || last === undefined) continue;
    const startFrame = Math.min(clipEndFrame - 1, eventFrame(clipStartFrame, first.offsetTicks, fps));
    const endTicks = last.offsetTicks + last.durationTicks;
    const rawEnd = eventFrame(clipStartFrame, endTicks, fps);
    const nextGroupFirst = speech.words[i + groupSize];
    const nextStart =
      nextGroupFirst !== undefined
        ? eventFrame(clipStartFrame, nextGroupFirst.offsetTicks, fps)
        : clipEndFrame;
    const endFrame = Math.max(startFrame + 1, Math.min(clipEndFrame, Math.max(rawEnd, nextStart)));
    spans.push({
      startFrame,
      endFrame,
      text: group.map((w) => w.text).join(' '),
    });
  }
  return spans;
}

/**
 * Trusted minimal internal expansion for M1 vertical slice (Issue 013).
 * Explicitly marked `provisional: true`; replaced by canonical lock compiler in Issue 019.
 */
export function compileProvisionalSlice(
  project: ProjectSource,
  registry: CatalogRegistry,
  preparedSpeech: Readonly<Record<string, FrozenSpeech>> = {},
): ProvisionalCompiledSlice {
  const assetFiles: Record<string, string> = {};
  const scenes: ProvisionalScenePlan[] = [];
  let cursor = 0;

  for (const scene of project.scenes) {
    if (scene.template !== 'presenter' && scene.template !== 'chart') {
      throw new Error(
        `Provisional M1 expander only supports "presenter" and "chart" templates, got "${scene.template}".`,
      );
    }

    const bgEntry = registry.resolve(scene.background);
    if (!bgEntry?.distFilePath) {
      throw new Error(`Missing built dist file for background "${scene.background}".`);
    }
    assetFiles[scene.background] = bgEntry.distFilePath;

    const actors: ProvisionalActorPlan[] = scene.actors.map((a) => {
      const entry = registry.resolve(a.asset);
      if (!entry?.distFilePath) {
        throw new Error(`Missing built dist file for actor "${a.asset}".`);
      }
      assetFiles[a.asset] = entry.distFilePath;
      const talkingRanges = scene.speech
        .filter((sp) => sp.actor === a.id)
        .map((sp) => ({
          startFrame: sp.startFrame,
          endFrame: sp.startFrame + sp.durationFrames,
        }));
      return {
        id: a.id,
        assetRef: a.asset,
        x: a.position[0],
        y: a.position[1],
        scale: a.scale,
        z: a.z,
        talkingRanges,
      };
    });

    const captions: ProvisionalCaptionSpan[] = [];
    for (let spi = 0; spi < scene.speech.length; spi++) {
      const sp = scene.speech[spi];
      if (sp === undefined) continue;
      const frozen = preparedSpeech[`${scene.id}:${spi}`];
      const clipEnd = sp.startFrame + sp.durationFrames;
      captions.push(...buildCaptionSpans(sp.startFrame, clipEnd, project.profile.fps, frozen, sp.text));
    }

    const heading = scene.content.heading ?? '';
    const body = scene.content.kind === 'presenter' ? scene.content.body : undefined;
    const chart = scene.content.kind === 'chart' ? scene.content : undefined;

    scenes.push({
      id: scene.id,
      template: scene.template,
      globalStartFrame: cursor,
      durationFrames: scene.durationFrames,
      backgroundRef: scene.background,
      transition: {
        kind: scene.transition.kind,
        durationFrames: scene.transition.durationFrames,
      },
      heading,
      ...(body !== undefined ? { body } : {}),
      actors,
      ...(chart !== undefined ? { chart } : {}),
      captions,
    });

    cursor += scene.durationFrames;
  }

  // Ensure total sample alignment is valid at compilation time.
  frameToSampleFloor(cursor, project.profile.fps);

  const hashPayload = canonicalSort({
    compilerVersion: '0.1.0-m1-provisional',
    project,
    speechHashes: Object.entries(preparedSpeech)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => [k, v.pcmHash]),
    assetHashes: Object.keys(assetFiles)
      .sort()
      .map((ref) => [ref, registry.resolve(ref)?.sha256 ?? '']),
  });
  const contentHash = createHash('sha256').update(JSON.stringify(hashPayload), 'utf8').digest('hex');

  return {
    provisional: true,
    compilerVersion: '0.1.0-m1-provisional',
    contentHash,
    projectId: project.id,
    seed: project.seed,
    profile: { ...project.profile },
    totalFrames: cursor,
    assetFiles,
    scenes,
  };
}
