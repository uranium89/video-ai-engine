import type { EngineErrorCode, SpeechRequest } from '@video-ai-engine/contracts';

const LOCALE_RE = /^[a-z]{2,3}-[A-Z]{2}$/;
const VOICE_RE = /^[A-Za-z0-9:.-]+$/;
// XML 1.0 forbids C0 control characters except TAB (0x09), LF (0x0A), CR (0x0D).
const DISALLOWED_XML_CONTROL_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F]/;
const UNSAFE_MARKUP_RE = /<!\s*(doctype|entity)\b|<\s*audio\b|<\s*script\b/i;

export class SsmlValidationError extends Error {
  readonly code: EngineErrorCode;

  constructor(code: EngineErrorCode, message: string) {
    super(message);
    this.name = 'SsmlValidationError';
    this.code = code;
  }
}

export interface SsmlBuildOptions {
  /** Optional strict allowlist of permitted voice names. */
  readonly allowedVoices?: readonly string[];
  /** Optional strict allowlist of permitted locales. */
  readonly allowedLocales?: readonly string[];
}

/**
 * Escapes plain text for safe embedding inside an XML SSML element.
 * Rejects disallowed XML 1.0 control characters.
 * Traces to BR-M3-001.
 */
export function escapeXmlText(text: string): string {
  if (DISALLOWED_XML_CONTROL_RE.test(text)) {
    throw new SsmlValidationError(
      'SCHEMA_INVALID',
      'Speech text contains disallowed XML control characters.',
    );
  }
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

/**
 * Rejects dangerous markup patterns (DTD/entity declarations, external audio, script tags)
 * in raw user/agent text before escaping.
 * Traces to BR-M3-001.
 */
export function rejectUnsafeSsmlInput(text: string): void {
  if (UNSAFE_MARKUP_RE.test(text)) {
    throw new SsmlValidationError(
      'SCHEMA_INVALID',
      'Speech text must be plain text and must not contain DTD, entity, audio, or script markup.',
    );
  }
}

/**
 * Validates voice and locale identifiers and checks optional allowlists.
 * Traces to BR-M3-001.
 */
export function validateVoiceAndLocale(
  voice: string,
  locale: string,
  options: SsmlBuildOptions = {},
): void {
  if (!LOCALE_RE.test(locale)) {
    throw new SsmlValidationError(
      'SCHEMA_INVALID',
      `Invalid speech locale "${locale}". Expected BCP-47 form like "en-US" or "vi-VN".`,
    );
  }
  if (!VOICE_RE.test(voice)) {
    throw new SsmlValidationError(
      'VOICE_UNSUPPORTED',
      `Invalid speech voice identifier "${voice}".`,
    );
  }
  if (options.allowedLocales !== undefined && !options.allowedLocales.includes(locale)) {
    throw new SsmlValidationError(
      'VOICE_UNSUPPORTED',
      `Locale "${locale}" is not in the configured allowlist.`,
    );
  }
  if (options.allowedVoices !== undefined && !options.allowedVoices.includes(voice)) {
    throw new SsmlValidationError(
      'VOICE_UNSUPPORTED',
      `Voice "${voice}" is not in the configured allowlist.`,
    );
  }
}

/**
 * Builds canonical SSML strictly from XML-escaped plain text and validated voice/locale.
 * Arbitrary SSML passthrough is intentionally prohibited.
 * Traces to BR-M3-001.
 */
export function buildCanonicalSsml(
  request: SpeechRequest,
  options: SsmlBuildOptions = {},
): string {
  if (request.text.trim().length === 0) {
    throw new SsmlValidationError('SCHEMA_INVALID', 'Speech text must be non-empty.');
  }
  rejectUnsafeSsmlInput(request.text);
  validateVoiceAndLocale(request.voice, request.locale, options);
  const escaped = escapeXmlText(request.text);
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${request.locale}"><voice name="${request.voice}">${escaped}</voice></speak>`;
}
