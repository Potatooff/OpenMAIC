// @vitest-environment jsdom
import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAudioRecorder } from '@/lib/hooks/use-audio-recorder';

vi.mock('@/lib/hooks/use-i18n', () => ({
  useI18n: () => ({ locale: 'en-US', t: (key: string) => key }),
}));
vi.mock('@/lib/model-settings/capabilities', () => ({
  loadModelCapabilities: async () => ({ asr: { registryId: 'cohere-asr', modelId: 'cohere' } }),
}));
vi.mock('@/lib/store/settings', () => ({
  useSettingsStore: { getState: () => ({ asrLanguage: 'en' }) },
  resolveASRLanguage: () => 'en',
}));
vi.mock('@/lib/audio/wav-utils', () => ({
  normalizeASRUploadAudio: async (_provider: string, blob: Blob) => ({
    blob,
    fileName: 'recording.wav',
  }),
}));
const live = vi.hoisted(() => ({
  start: vi.fn(),
  words: undefined as undefined | ((text: string) => void),
}));
vi.mock('@/lib/audio/live-capture', () => ({
  liveCapable: () => true,
  startLiveCapture: (options: { onWords: (text: string) => void }) => {
    live.words = options.onWords;
    return live.start(options);
  },
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const track = { stop: vi.fn() };
const stream = { getTracks: () => [track] } as unknown as MediaStream;
let root: Root | undefined;
let recorder: ReturnType<typeof useAudioRecorder>;
const onTranscription = vi.fn();

async function mount() {
  function Probe() {
    const value = useAudioRecorder({ onTranscription });
    useEffect(() => {
      recorder = value;
    }, [value]);
    return null;
  }
  root = createRoot(document.createElement('div'));
  await act(async () => root!.render(createElement(Probe)));
}

beforeEach(() => {
  live.start.mockReset();
  onTranscription.mockClear();
  track.stop.mockClear();
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) } });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ text: 'whole recording' })));
  vi.stubGlobal(
    'MediaRecorder',
    class {
      state = 'inactive';
      start() {
        this.state = 'recording';
      }
    },
  );
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  vi.unstubAllGlobals();
});

describe('live words', () => {
  it('shows the words as they come and hands over the final text', async () => {
    const capture = { finish: vi.fn(async () => ({ text: 'Hello there.' })), cancel: vi.fn() };
    live.start.mockResolvedValue(capture);
    await mount();
    await act(async () => recorder.startRecording());
    expect(recorder.isRecording).toBe(true);
    await act(async () => live.words!('Hello th'));
    expect(recorder.liveWords).toBe('Hello th');
    await act(async () => recorder.stopRecording());
    await vi.waitFor(() => expect(onTranscription).toHaveBeenCalledWith('Hello there.'));
    expect(track.stop).toHaveBeenCalled();
    expect(recorder.liveWords).toBe('');
    expect(recorder.isProcessing).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends the whole recording when live words fail midway', async () => {
    const wav = new Blob([new Uint8Array(44)], { type: 'audio/wav' });
    live.start.mockResolvedValue({ finish: async () => ({ recording: wav }), cancel: vi.fn() });
    await mount();
    await act(async () => recorder.startRecording());
    await act(async () => recorder.stopRecording());
    await vi.waitFor(() => expect(onTranscription).toHaveBeenCalledWith('whole recording'));
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('records the usual way when the service has no live words', async () => {
    live.start.mockResolvedValue(null);
    await mount();
    await act(async () => recorder.startRecording());
    expect(recorder.isRecording).toBe(true);
    expect(live.start).toHaveBeenCalledOnce();
  });

  it('stops listening when cancelled', async () => {
    const capture = { finish: vi.fn(), cancel: vi.fn() };
    live.start.mockResolvedValue(capture);
    await mount();
    await act(async () => recorder.startRecording());
    await act(async () => recorder.cancelRecording());
    expect(capture.cancel).toHaveBeenCalled();
    expect(capture.finish).not.toHaveBeenCalled();
    expect(recorder.isRecording).toBe(false);
  });
});
