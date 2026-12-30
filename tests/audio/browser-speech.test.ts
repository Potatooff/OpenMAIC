import { describe, expect, it } from 'vitest';
import { browserSpeechRecognitionUsable } from '@/lib/audio/browser-speech';

const win = (extra: Record<string, unknown>, nav: Record<string, unknown> = {}) =>
  ({ ...extra, navigator: nav }) as unknown as Window;

describe('browserSpeechRecognitionUsable', () => {
  it('needs the Web Speech API', () => {
    expect(browserSpeechRecognitionUsable(win({}))).toBe(false);
    expect(browserSpeechRecognitionUsable(win({ webkitSpeechRecognition: class {} }))).toBe(true);
  });

  it('treats Brave as having no recognition service', () => {
    expect(
      browserSpeechRecognitionUsable(win({ webkitSpeechRecognition: class {} }, { brave: {} })),
    ).toBe(false);
  });
});
