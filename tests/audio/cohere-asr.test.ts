import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { transcribeAudio } from '@/lib/audio/asr-providers';
import { ASR_PROVIDERS } from '@/lib/audio/constants';

const mockFetch = vi.hoisted(() => vi.fn() as Mock);
// The provider adapters now issue requests through undici's fetch (with a
// pinned dispatcher), not the Next-patched global, so the double lives here.
vi.mock('undici', async (importOriginal) => {
  const actual = await importOriginal<typeof import('undici')>();
  return { ...actual, fetch: mockFetch };
});

function wavBuffer(): Buffer {
  const buf = Buffer.alloc(16);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(8, 4);
  buf.write('WAVE', 8, 'ascii');
  return buf;
}

describe('Cohere Transcribe ASR', () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it('exposes the 14 languages the model was trained on plus auto-detect', () => {
    expect(ASR_PROVIDERS['cohere-asr'].supportedLanguages).toEqual([
      'auto',
      'ar',
      'de',
      'el',
      'en',
      'es',
      'fr',
      'it',
      'ja',
      'ko',
      'nl',
      'pl',
      'pt',
      'vi',
      'zh',
    ]);
    expect(ASR_PROVIDERS['cohere-asr'].requiresApiKey).toBe(false);
    expect(ASR_PROVIDERS['cohere-asr'].defaultModelId).toBe('cohere');
  });

  it('posts to the local vLLM server with the default model and no language hint', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ text: 'hello' }),
    });

    const result = await transcribeAudio({ providerId: 'cohere-asr' }, wavBuffer());

    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:8000/v1/audio/transcriptions',
      expect.objectContaining({ method: 'POST', headers: {} }),
    );
    const formData = mockFetch.mock.calls[0][1].body as FormData;
    expect(formData.get('model')).toBe('cohere');
    expect(formData.get('response_format')).toBe('json');
    expect(formData.get('language')).toBeNull();
    expect(formData.get('file')).toBeInstanceOf(Blob);
    expect(result).toEqual({ text: 'hello' });
  });

  it('passes an explicit language and honours a configured base URL', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ text: 'bonjour' }),
    });

    await transcribeAudio(
      { providerId: 'cohere-asr', baseUrl: 'http://host:9000/v1/', language: 'fr' },
      wavBuffer(),
    );

    expect(mockFetch.mock.calls[0][0]).toBe('http://host:9000/v1/audio/transcriptions');
    const formData = mockFetch.mock.calls[0][1].body as FormData;
    expect(formData.get('language')).toBe('fr');
  });

  it("sends the server's API key as a bearer token", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ text: 'hello' }),
    });

    await transcribeAudio({ providerId: 'cohere-asr', apiKey: 'asr-secret' }, wavBuffer());

    expect(mockFetch.mock.calls[0][1].headers).toEqual({ Authorization: 'Bearer asr-secret' });
  });

  it('surfaces server errors instead of swallowing them', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
      text: async () => 'boom',
    });

    await expect(transcribeAudio({ providerId: 'cohere-asr' }, wavBuffer())).rejects.toThrow(
      /Custom ASR API error \(500\)/,
    );
  });
});
