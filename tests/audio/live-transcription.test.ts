/** Live words: the Runtime passes audio to the speech service and its transcript back. */
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import { resetLiveTranscriptionsForTests } from '@/lib/server/audio/live-transcription';
import { setDeploymentConfigForTests } from '@/lib/server/model-config/runtime';
import { speechCall } from '@/tests/helpers/speech-call';

const mockFetch = vi.hoisted(() => vi.fn() as Mock);
vi.mock('undici', async (importOriginal) => {
  const actual = await importOriginal<typeof import('undici')>();
  return { ...actual, fetch: mockFetch };
});

const answer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function useProvider(preset: string, model: string) {
  setDeploymentConfigForTests({
    layer: {
      source: 'deployment',
      config: {
        providers: {
          asr: { preset, apiKey: 'asr-key', baseUrl: 'http://127.0.0.1:8000/v1', models: [model] },
        },
        slots: { asr: `asr:${model}` },
      },
    },
  } as never);
}

const pcm = (samples: number) => Buffer.alloc(samples * 2, 1).toString('base64');

beforeEach(() => {
  mockFetch.mockReset();
  resetLiveTranscriptionsForTests();
  useProvider('cohere-asr', 'cohere');
});
afterEach(() => resetLiveTranscriptionsForTests());

describe('live transcription', () => {
  it('starts, streams and finishes at the speech service', async () => {
    const transcript = {
      segments: [{ text: 'Hello there.', final: false }],
      partial: 'how',
      done: false,
    };
    mockFetch
      .mockResolvedValueOnce(answer({ id: 'remote-1', language: 'en', sample_rate: 16000 }))
      .mockResolvedValueOnce(answer({ ...transcript, extra: 'dropped' }))
      .mockResolvedValueOnce(answer(transcript))
      .mockResolvedValueOnce(
        answer({
          segments: [
            { text: 'Hello there.', final: true },
            { text: 'How are you?', final: true },
          ],
          partial: '',
          done: true,
        }),
      );

    const started = await speechCall('startLiveTranscription', { body: { language: 'en' } });
    expect(started.status).toBe(200);
    const { id, sampleRate } = await started.json();
    expect(sampleRate).toBe(16000);
    expect(id).not.toBe('remote-1');
    expect(mockFetch.mock.calls[0][0]).toBe('http://127.0.0.1:8000/v1/audio/live');
    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({ language: 'en' });
    expect(mockFetch.mock.calls[0][1].headers).toMatchObject({ Authorization: 'Bearer asr-key' });

    const next = await speechCall('continueLiveTranscription', { id, body: { audio: pcm(4000) } });
    expect(await next.json()).toEqual(transcript);
    expect(mockFetch.mock.calls[1][0]).toBe('http://127.0.0.1:8000/v1/audio/live/remote-1');
    const sent = mockFetch.mock.calls[1][1].body as Blob;
    expect(sent.size).toBe(8000);

    const last = await speechCall('continueLiveTranscription', {
      id,
      body: { audio: pcm(100), finish: true },
    });
    expect(await last.json()).toMatchObject({ done: true, partial: '' });
    expect(mockFetch.mock.calls[3][0]).toBe('http://127.0.0.1:8000/v1/audio/live/remote-1/finish');

    const after = await speechCall('continueLiveTranscription', { id, body: { audio: pcm(10) } });
    expect(after.status).toBe(404);
  });

  it('keeps an owner from another owner’s transcription', async () => {
    mockFetch.mockResolvedValueOnce(answer({ id: 'remote-2', sample_rate: 16000 }));
    const { id } = await (await speechCall('startLiveTranscription', { body: {} })).json();
    const other = await speechCall('continueLiveTranscription', {
      id,
      body: { audio: pcm(10) },
      principal: { ownerId: 'someone-else' },
    });
    expect(other.status).toBe(404);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('refuses odd PCM before it reaches the service', async () => {
    mockFetch.mockResolvedValueOnce(answer({ id: 'remote-3', sample_rate: 16000 }));
    const { id } = await (await speechCall('startLiveTranscription', { body: {} })).json();
    const odd = await speechCall('continueLiveTranscription', {
      id,
      body: { audio: Buffer.from([1, 2, 3]).toString('base64') },
    });
    expect(odd.status).toBe(400);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('answers 501 when the service has live words off', async () => {
    mockFetch.mockResolvedValueOnce(answer({ error: { type: 'live_off' } }, 501));
    const started = await speechCall('startLiveTranscription', { body: {} });
    expect(started.status).toBe(501);
    expect((await started.json()).error.code).toBe('NOT_IMPLEMENTED');
  });

  it('answers 501 for a provider without live words, without calling it', async () => {
    useProvider('openai-whisper', 'whisper-1');
    const started = await speechCall('startLiveTranscription', { body: {} });
    expect(started.status).toBe(501);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
