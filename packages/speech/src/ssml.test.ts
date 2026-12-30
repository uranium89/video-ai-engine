import { describe, expect, it } from 'vitest';
import {
  buildCanonicalSsml,
  escapeXmlText,
  rejectUnsafeSsmlInput,
  SsmlValidationError,
  validateVoiceAndLocale,
} from './ssml.js';

describe('BR-M3-001: SSML allowlist and injection defense', () => {
  it('builds canonical SSML from XML-escaped plain text', () => {
    const ssml = buildCanonicalSsml({
      voice: 'en-US-AndrewNeural',
      locale: 'en-US',
      text: 'A & B < "C" > \'D\'',
      lipSync: true,
    });
    expect(ssml).toBe(
      '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-US"><voice name="en-US-AndrewNeural">A &amp; B &lt; &quot;C&quot; &gt; &apos;D&apos;</voice></speak>',
    );
  });

  it('preserves Unicode including Vietnamese diacritics', () => {
    const ssml = buildCanonicalSsml({
      voice: 'vi-VN-HoaiMyNeural',
      locale: 'vi-VN',
      text: 'Xin chào Việt Nam! Hôm nay trời đẹp.',
      lipSync: true,
    });
    expect(ssml).toContain('Xin chào Việt Nam! Hôm nay trời đẹp.');
    expect(ssml).toContain('xml:lang="vi-VN"');
  });

  it('rejects DTD, entity declarations, audio tags, and script tags', () => {
    const payloads = [
      '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>',
      '<!ENTITY secret SYSTEM "http://example.invalid">',
      '<audio src="https://example.invalid/evil.wav"/>',
      '<script>alert(1)</script>',
      'hello <AUDIO src="x"> world',
    ];
    for (const payload of payloads) {
      expect(() => rejectUnsafeSsmlInput(payload)).toThrow(SsmlValidationError);
      expect(() =>
        buildCanonicalSsml({
          voice: 'en-US-AndrewNeural',
          locale: 'en-US',
          text: payload,
          lipSync: false,
        }),
      ).toThrow(SsmlValidationError);
    }
  });

  it('rejects disallowed XML 1.0 control characters and empty text', () => {
    expect(() => escapeXmlText('bad\x00char')).toThrow(SsmlValidationError);
    expect(() => escapeXmlText('bad\x0Bchar')).toThrow(SsmlValidationError);
    expect(() =>
      buildCanonicalSsml({
        voice: 'en-US-AndrewNeural',
        locale: 'en-US',
        text: '   ',
        lipSync: false,
      }),
    ).toThrow(SsmlValidationError);
  });

  it('validates voice and locale syntax and enforces allowlists', () => {
    expect(() => validateVoiceAndLocale('bad voice!', 'en-US')).toThrow(SsmlValidationError);
    expect(() => validateVoiceAndLocale('en-US-AndrewNeural', 'english')).toThrow(
      SsmlValidationError,
    );
    expect(() =>
      validateVoiceAndLocale('en-US-AndrewNeural', 'en-US', {
        allowedVoices: ['vi-VN-HoaiMyNeural'],
      }),
    ).toThrow(SsmlValidationError);
    expect(() =>
      validateVoiceAndLocale('en-US-AndrewNeural', 'en-US', {
        allowedLocales: ['vi-VN'],
      }),
    ).toThrow(SsmlValidationError);
  });
});
