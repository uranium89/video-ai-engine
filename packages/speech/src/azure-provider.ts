import { createHash } from 'node:crypto';
import type {
  FrozenSpeech,
  SpeechProvider,
  SpeechRequest,
  SpeechSynthesisReceipt,
  VisemeTiming,
  WordTiming,
} from '@video-ai-engine/contracts';
import { AUDIO_SAMPLE_RATE } from '@video-ai-engine/timeline';
import { buildCanonicalSsml, type SsmlBuildOptions } from './ssml.js';
import { decodeMonoWav } from './wav.js';

export const AZURE_SPEECH_FORMAT = 'Riff48Khz16BitMonoPcm' as const;
export const AZURE_SPEECH_NORMALIZER_VERSION = '1.0.0-m3' as const;

export interface AzureWordEvent {
  readonly offsetTicks: number;
  readonly durationTicks: number;
  readonly text: string;
  readonly boundaryType?: 'Word' | 'Punctuation' | 'Sentence';
}

export interface AzureVisemeEvent {
  readonly offsetTicks: number;
  readonly id: number;
}

export interface AzureSynthesisOutput {
  readonly wavBytes: Uint8Array;
  readonly words: readonly AzureWordEvent[];
  readonly visemes: readonly AzureVisemeEvent[];
}

export interface AzureTransportOptions {
  readonly region: string;
  readonly voice: string;
  readonly locale: string;
  readonly format: typeof AZURE_SPEECH_FORMAT;
  readonly requestVisemes: boolean;
}

/**
 * Injectable transport boundary so offline tests can exercise the full Azure adapter
 * (SSML allowlist, budgets, timeouts, cancellation, retries, receipts) with zero network access.
 */
export interface AzureSpeechTransport {
  synthesize(
    ssml: string,
    options: AzureTransportOptions,
    signal: AbortSignal,
  ): Promise<AzureSynthesisOutput>;
}

export class AzureProviderError extends Error {
  readonly code: 'PROVIDER_FAILURE' | 'MISSING_DEPENDENCY' | 'VISEME_MISSING' | 'RESOURCE_LIMIT';
  readonly transient: boolean;

  constructor(
    code: AzureProviderError['code'],
    message: string,
    options: { transient?: boolean; cause?: unknown } = {},
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'AzureProviderError';
    this.code = code;
    this.transient = options.transient ?? false;
  }
}

export interface AzureSpeechProviderConfig {
  readonly subscriptionKey?: string;
  readonly region?: string;
  readonly transport?: AzureSpeechTransport;
  readonly maxCharacters?: number;
  readonly timeoutMs?: number;
  /** Default 0 (no blind paid retries). Capped at 1 for transient errors. */
  readonly maxRetries?: 0 | 1;
  readonly ssmlOptions?: SsmlBuildOptions;
}

export interface AzureSpeechResult {
  readonly metadata: FrozenSpeech;
  readonly wavBytes: Uint8Array;
  readonly ssml: string;
  readonly ssmlHash: string;
  readonly region: string;
  readonly degradedLipSync: boolean;
  readonly receipt: SpeechSynthesisReceipt;
}

function sha256Hex(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function redactSecret(message: string, secret: string | undefined): string {
  if (!secret || secret.length === 0) return message;
  return message.replaceAll(secret, '[REDACTED]');
}

/**
 * Computes a collision-resistant SHA-256 cache key including provider, region, voice,
 * locale, canonical SSML, audio format, and normalizer version.
 * Traces to BR-M3-003.
 */
export function computeExtendedSpeechCacheKey(params: {
  readonly provider: string;
  readonly region: string;
  readonly voice: string;
  readonly locale: string;
  readonly ssml: string;
  readonly format: string;
  readonly normalizerVersion: string;
}): string {
  const canonical = JSON.stringify({
    format: params.format,
    locale: params.locale,
    normalizerVersion: params.normalizerVersion,
    provider: params.provider,
    region: params.region,
    ssml: params.ssml,
    voice: params.voice,
  });
  return sha256Hex(canonical);
}

/**
 * Creates a combined AbortSignal that fires when either the caller aborts or the timeout elapses.
 */
function createTimeoutSignal(
  callerSignal: AbortSignal | undefined,
  timeoutMs: number,
): { readonly signal: AbortSignal; readonly cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`Azure speech request timed out after ${timeoutMs} ms`));
  }, timeoutMs);

  const onCallerAbort = (): void => {
    controller.abort(callerSignal?.reason ?? new Error('Speech synthesis canceled'));
  };

  if (callerSignal?.aborted) {
    clearTimeout(timer);
    controller.abort(callerSignal.reason ?? new Error('Speech synthesis canceled'));
  } else {
    callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      callerSignal?.removeEventListener('abort', onCallerAbort);
    },
  };
}

interface SpeechSdkModule {
  SpeechConfig: {
    fromSubscription(key: string, region: string): {
      speechSynthesisOutputFormat: number;
      speechSynthesisVoiceName: string;
      speechSynthesisLanguage: string;
    };
  };
  SpeechSynthesisOutputFormat: {
    Riff48Khz16BitMonoPcm: number;
  };
  SpeechSynthesizer: new (speechConfig: unknown, audioConfig: unknown) => {
    wordBoundary?: (
      sender: unknown,
      event: {
        audioOffset: number;
        duration: number;
        text: string;
        boundaryType?: number;
      },
    ) => void;
    visemeReceived?: (
      sender: unknown,
      event: {
        audioOffset: number;
        visemeId: number;
      },
    ) => void;
    speakSsmlAsync(
      ssml: string,
      cb: (result: { reason: number; audioData: ArrayBuffer; errorDetails?: string }) => void,
      errCb: (err: string) => void,
    ): void;
    close(): void;
  };
  ResultReason: {
    SynthesizingAudioCompleted: number;
  };
}

/**
 * Default SDK-backed transport using dynamic import so offline workspaces do not require
 * the Azure Speech SDK package to be installed for mock testing or rendering.
 */
class DynamicAzureSdkTransport implements AzureSpeechTransport {
  constructor(
    private readonly subscriptionKey: string,
    private readonly region: string,
  ) {}

  async synthesize(
    ssml: string,
    options: AzureTransportOptions,
    signal: AbortSignal,
  ): Promise<AzureSynthesisOutput> {
    if (signal.aborted) {
      throw new AzureProviderError('PROVIDER_FAILURE', 'Speech synthesis canceled.');
    }

    let sdk: SpeechSdkModule;
    try {
      const moduleName = 'microsoft-cognitiveservices-speech-sdk';
      sdk = (await import(moduleName)) as SpeechSdkModule;
    } catch (err: unknown) {
      throw new AzureProviderError(
        'MISSING_DEPENDENCY',
        'Azure Speech SDK package "microsoft-cognitiveservices-speech-sdk" is not installed. Pin and install it before running live Azure synthesis.',
        { cause: err },
      );
    }

    const speechConfig = sdk.SpeechConfig.fromSubscription(this.subscriptionKey, this.region);
    speechConfig.speechSynthesisOutputFormat =
      sdk.SpeechSynthesisOutputFormat.Riff48Khz16BitMonoPcm;
    speechConfig.speechSynthesisVoiceName = options.voice;
    speechConfig.speechSynthesisLanguage = options.locale;

    const words: AzureWordEvent[] = [];
    const visemes: AzureVisemeEvent[] = [];
    const synthesizer = new sdk.SpeechSynthesizer(speechConfig, null);

    try {
      synthesizer.wordBoundary = (_sender, event) => {
        // BoundaryType 0 = Word, 1 = Punctuation, 2 = Sentence in Speech SDK
        const boundaryType =
          event.boundaryType === 1
            ? 'Punctuation'
            : event.boundaryType === 2
              ? 'Sentence'
              : 'Word';
        words.push({
          offsetTicks: Math.max(0, Math.round(event.audioOffset)),
          durationTicks: Math.max(0, Math.round(event.duration)),
          text: event.text,
          boundaryType,
        });
      };

      if (options.requestVisemes) {
        synthesizer.visemeReceived = (_sender, event) => {
          visemes.push({
            offsetTicks: Math.max(0, Math.round(event.audioOffset)),
            id: event.visemeId,
          });
        };
      }

      const audioData = await new Promise<ArrayBuffer>((resolve, reject) => {
        const onAbort = (): void => {
          reject(new AzureProviderError('PROVIDER_FAILURE', 'Speech synthesis canceled.'));
        };
        signal.addEventListener('abort', onAbort, { once: true });

        synthesizer.speakSsmlAsync(
          ssml,
          (result) => {
            signal.removeEventListener('abort', onAbort);
            if (result.reason === sdk.ResultReason.SynthesizingAudioCompleted) {
              resolve(result.audioData);
            } else {
              const sanitized = redactSecret(
                result.errorDetails ?? 'Azure synthesis failed.',
                this.subscriptionKey,
              );
              reject(new AzureProviderError('PROVIDER_FAILURE', sanitized));
            }
          },
          (err) => {
            signal.removeEventListener('abort', onAbort);
            const sanitized = redactSecret(String(err), this.subscriptionKey);
            reject(new AzureProviderError('PROVIDER_FAILURE', sanitized));
          },
        );
      });

      return {
        wavBytes: new Uint8Array(audioData),
        words,
        visemes,
      };
    } finally {
      synthesizer.close();
    }
  }
}

/**
 * Azure Speech adapter enforcing canonical SSML allowlist, credential redaction,
 * character budget, timeout, AbortSignal cancellation, bounded retries, and
 * normalized 48 kHz mono 16-bit PCM output.
 * Traces to BR-M3-001, BR-M3-002, BR-M3-003, and BR-M3-004.
 */
export class AzureSpeechProvider implements SpeechProvider {
  readonly id = 'azure';
  readonly region: string;

  private readonly subscriptionKey: string | undefined;
  private readonly transport: AzureSpeechTransport;
  private readonly maxCharacters: number;
  private readonly timeoutMs: number;
  private readonly maxRetries: 0 | 1;
  private readonly ssmlOptions: SsmlBuildOptions;

  constructor(config: AzureSpeechProviderConfig = {}) {
    this.subscriptionKey = config.subscriptionKey ?? process.env['AZURE_SPEECH_KEY'];
    this.region = config.region ?? process.env['AZURE_SPEECH_REGION'] ?? '';
    this.maxCharacters = config.maxCharacters ?? 5000;
    this.timeoutMs = config.timeoutMs ?? 30_000;
    this.maxRetries = config.maxRetries === 1 ? 1 : 0;
    this.ssmlOptions = config.ssmlOptions ?? {};

    if (config.transport !== undefined) {
      this.transport = config.transport;
    } else {
      if (!this.subscriptionKey || this.subscriptionKey.trim().length === 0) {
        throw new AzureProviderError(
          'PROVIDER_FAILURE',
          'Missing Azure Speech subscription key. Set AZURE_SPEECH_KEY in Node environment.',
        );
      }
      if (this.region.trim().length === 0) {
        throw new AzureProviderError(
          'PROVIDER_FAILURE',
          'Missing Azure Speech region. Set AZURE_SPEECH_REGION in Node environment.',
        );
      }
      this.transport = new DynamicAzureSdkTransport(this.subscriptionKey, this.region);
    }
  }

  async synthesizeWithAudio(
    request: SpeechRequest,
    callerSignal?: AbortSignal,
  ): Promise<AzureSpeechResult> {
    if (callerSignal?.aborted) {
      throw new AzureProviderError('PROVIDER_FAILURE', 'Speech synthesis canceled.');
    }
    if (request.text.length > this.maxCharacters) {
      throw new AzureProviderError(
        'RESOURCE_LIMIT',
        `Speech text length ${request.text.length} exceeds character budget ${this.maxCharacters}.`,
      );
    }

    const ssml = buildCanonicalSsml(request, this.ssmlOptions);
    const ssmlHash = sha256Hex(ssml);
    const cacheKey = computeExtendedSpeechCacheKey({
      provider: this.id,
      region: this.region,
      voice: request.voice,
      locale: request.locale,
      ssml,
      format: AZURE_SPEECH_FORMAT,
      normalizerVersion: AZURE_SPEECH_NORMALIZER_VERSION,
    });

    let lastError: unknown;
    let raw: AzureSynthesisOutput | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const { signal, cleanup } = createTimeoutSignal(callerSignal, this.timeoutMs);
      try {
        raw = await this.transport.synthesize(
          ssml,
          {
            region: this.region,
            voice: request.voice,
            locale: request.locale,
            format: AZURE_SPEECH_FORMAT,
            requestVisemes: request.lipSync,
          },
          signal,
        );
        break;
      } catch (err: unknown) {
        lastError = err;
        const isTransient = err instanceof AzureProviderError && err.transient;
        if (!isTransient || attempt >= this.maxRetries || callerSignal?.aborted) {
          const rawMessage = err instanceof Error ? err.message : String(err);
          const safeMessage = redactSecret(rawMessage, this.subscriptionKey);
          if (err instanceof AzureProviderError) {
            throw new AzureProviderError(err.code, safeMessage, {
              transient: err.transient,
              cause: err,
            });
          }
          throw new AzureProviderError('PROVIDER_FAILURE', safeMessage, { cause: err });
        }
      } finally {
        cleanup();
      }
    }

    if (raw === undefined) {
      throw new AzureProviderError(
        'PROVIDER_FAILURE',
        redactSecret(
          lastError instanceof Error ? lastError.message : 'Azure synthesis returned no output.',
          this.subscriptionKey,
        ),
      );
    }

    // Validate 48 kHz mono 16-bit PCM WAV before accepting into cache/lock.
    const decoded = decodeMonoWav(raw.wavBytes);
    if (decoded.sampleRate !== AUDIO_SAMPLE_RATE || decoded.channels !== 1) {
      throw new AzureProviderError(
        'PROVIDER_FAILURE',
        `Expected 48000 Hz mono WAV from Azure Speech, got ${decoded.sampleRate} Hz ch=${decoded.channels}.`,
      );
    }

    const words: WordTiming[] = raw.words
      .filter((w) => w.boundaryType === undefined || w.boundaryType === 'Word')
      .map((w) => ({
        offsetTicks: Math.max(0, Math.round(w.offsetTicks)),
        durationTicks: Math.max(0, Math.round(w.durationTicks)),
        text: w.text,
      }))
      .sort((a, b) => a.offsetTicks - b.offsetTicks);

    const visemes: VisemeTiming[] = raw.visemes
      .map((v) => {
        if (!Number.isInteger(v.id) || v.id < 0 || v.id > 21) {
          throw new AzureProviderError(
            'PROVIDER_FAILURE',
            `Azure returned out-of-range viseme ID ${v.id} (expected 0..21).`,
          );
        }
        return {
          offsetTicks: Math.max(0, Math.round(v.offsetTicks)),
          id: v.id,
        };
      })
      .sort((a, b) => a.offsetTicks - b.offsetTicks);

    if (request.lipSync && visemes.length === 0) {
      throw new AzureProviderError(
        'VISEME_MISSING',
        `Voice "${request.voice}" returned no viseme events for lipSync=true request.`,
      );
    }

    const degradedLipSync = !request.lipSync && visemes.length === 0;
    const pcmHash = sha256Hex(raw.wavBytes);

    const metadata: FrozenSpeech = {
      pcmHash,
      sampleRate: 48000,
      channels: 1,
      sampleCount: decoded.samples.length,
      words,
      visemes,
    };

    const receipt: SpeechSynthesisReceipt = {
      provider: this.id,
      ...(this.region.length > 0 ? { region: this.region } : {}),
      cacheKey,
      normalizerVersion: AZURE_SPEECH_NORMALIZER_VERSION,
      ssmlHash,
      pcmHash,
      sampleRate: 48000,
      channels: 1,
      sampleCount: decoded.samples.length,
      wordCount: words.length,
      visemeCount: visemes.length,
      cacheHit: false,
      degradedLipSync,
      timestamp: new Date().toISOString(),
    };

    return {
      metadata,
      wavBytes: raw.wavBytes,
      ssml,
      ssmlHash,
      region: this.region,
      degradedLipSync,
      receipt,
    };
  }

  async synthesize(request: SpeechRequest, signal: AbortSignal): Promise<FrozenSpeech> {
    const result = await this.synthesizeWithAudio(request, signal);
    return result.metadata;
  }
}
