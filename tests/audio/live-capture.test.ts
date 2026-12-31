import { describe, expect, it } from 'vitest';

import { downsampleToPcm16, liveCapable, liveText, pcm16Wav } from '@/lib/audio/live-capture';

describe('live capture helpers', () => {
  it('averages 48 kHz audio into 16 kHz PCM', () => {
    const input = new Float32Array([0, 0.5, 1, -1, -1, -1, 0.25, 0.25, 0.25]);
    expect(Array.from(downsampleToPcm16(input, 48000, 16000))).toEqual([16383, -32768, 8191]);
  });

  it('keeps 44.1 kHz audio at the right length', () => {
    expect(downsampleToPcm16(new Float32Array(44100), 44100, 16000)).toHaveLength(16000);
  });

  it('writes a mono 16-bit WAV', async () => {
    const wav = pcm16Wav(new Int16Array([1, -1, 2]), 16000);
    const bytes = new DataView(await wav.arrayBuffer());
    expect(wav.size).toBe(44 + 6);
    expect(bytes.getUint32(24, true)).toBe(16000);
    expect(bytes.getUint32(40, true)).toBe(6);
    expect(bytes.getInt16(46, true)).toBe(-1);
  });

  it('shows the finished sentences, then the open one', () => {
    expect(
      liveText({
        segments: [
          { text: 'Hello there.', final: true },
          { text: ' How are you? ', final: false },
        ],
        partial: 'I am',
      }),
    ).toBe('Hello there. How are you? I am');
    expect(liveText({ segments: [], partial: '' })).toBe('');
  });

  it('knows which providers stream live words', () => {
    expect(liveCapable('cohere-asr')).toBe(true);
    expect(liveCapable('openai-whisper')).toBe(false);
  });
});
