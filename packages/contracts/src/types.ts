export type Frame = number; // validated nonnegative integer
export type Fps = 24 | 30 | 60;
export type RendererBackend = 'webgpu' | 'webgl';

export interface RenderProfile {
  readonly width: number;
  readonly height: number;
  readonly fps: Fps;
  readonly requestedBackend: RendererBackend;
}

export interface BackendReceipt {
  readonly requestedBackend: RendererBackend;
  readonly resolvedBackend: RendererBackend;
  readonly adapter: string;
  readonly browserVersion: string;
  readonly pixiVersion: string;
  readonly isFallback: boolean;
}

export interface WordTiming {
  readonly offsetTicks: number;
  readonly durationTicks: number;
  readonly text: string;
}

export interface VisemeTiming {
  readonly offsetTicks: number;
  readonly id: number;
}

export interface FrozenSpeech {
  readonly pcmHash: string;
  readonly sampleRate: 48000;
  readonly channels: 1;
  readonly sampleCount: number;
  readonly words: readonly WordTiming[];
  readonly visemes: readonly VisemeTiming[];
}

export interface SpeechRequest {
  readonly voice: string;
  readonly locale: string;
  readonly text: string;
  readonly lipSync: boolean;
}

export interface SpeechProvider {
  synthesize(request: SpeechRequest, signal: AbortSignal): Promise<FrozenSpeech>;
}

/**
 * Redacted synthesis metadata receipt (never contains credentials or secrets).
 * Traces to BR-M3-002.
 */
export interface SpeechSynthesisReceipt {
  readonly provider: string;
  readonly region?: string;
  readonly cacheKey: string;
  readonly normalizerVersion: string;
  readonly ssmlHash: string;
  readonly pcmHash: string;
  readonly sampleRate: 48000;
  readonly channels: 1;
  readonly sampleCount: number;
  readonly wordCount: number;
  readonly visemeCount: number;
  readonly cacheHit: boolean;
  readonly degradedLipSync: boolean;
  readonly timestamp: string;
}

/**
 * Frame-aligned caption cue shared between lock compilation and SRT export.
 * Traces to BR-M3-005 and BR-M3-007.
 */
export interface CaptionCue {
  readonly startFrame: number;
  readonly endFrame: number;
  readonly text: string;
}

export interface CompiledProject {
  readonly version: 1;
  readonly lockHash: string;
  readonly totalFrames: number;
  readonly seed: number;
  readonly profile: {
    readonly width: number;
    readonly height: number;
    readonly fps: Fps;
  };
}

export interface DoctorReport {
  readonly timestamp: string;
  readonly os: {
    readonly platform: string;
    readonly release: string;
    readonly arch: string;
    readonly cpuModel: string;
    readonly totalMemoryBytes: number;
  };
  readonly node: {
    readonly version: string;
    readonly arch: string;
  };
  readonly pnpm: {
    readonly available: boolean;
    readonly version: string | null;
  };
  readonly ffmpeg: {
    readonly available: boolean;
    readonly version: string | null;
    readonly configuration: string | null;
    readonly encoders: readonly string[];
    readonly hasVideoToolboxH264: boolean;
    readonly hasLibx264: boolean;
    readonly hasAac: boolean;
  };
  readonly ffprobe: {
    readonly available: boolean;
    readonly version: string | null;
  };
  readonly browser: {
    readonly chromeAppFound: boolean;
    readonly chromePath: string | null;
  };
  readonly credentials: {
    readonly azureSpeechKeyPresent: boolean;
    readonly azureSpeechRegionPresent: boolean;
  };
}
