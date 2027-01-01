'use client';

/**
 * Live words in the page: the microphone's audio goes to the speech service a
 * quarter of a second at a time, and each answer is everything said so far.
 * The audio is also kept here, so when the live service fails midway the
 * whole recording can still be transcribed the usual way.
 */
import type { LiveTranscript } from '@/runtime/contract/generated/sdk';
import { ASR_PROVIDERS } from '@/lib/audio/constants';
import { createLogger } from '@/lib/logger';
import { speechErrorCode, speechRuntimeFor } from '@/lib/speech-client';

const log = createLogger('LiveCapture');

/** How often audio is sent, at most. */
const SEND_EVERY_MS = 250;
/** The service's limit is ten seconds per request; stay well under it. */
const MAX_SEND_SAMPLES_SECONDS = 8;

/** The service said it has no live words: don't ask again until the page reloads. */
let liveOff = false;

/** Whether the provider can stream live words, as far as the page knows. */
export function liveCapable(providerId: string): boolean {
  if (liveOff) return false;
  const provider = ASR_PROVIDERS[providerId as keyof typeof ASR_PROVIDERS];
  return Boolean(provider && 'livePath' in provider && provider.livePath);
}

/** The words of a transcript as one text: the finished sentences, then the open one. */
export function liveText(transcript: Pick<LiveTranscript, 'segments' | 'partial'>): string {
  return [...transcript.segments.map((segment) => segment.text), transcript.partial]
    .map((text) => text.trim())
    .filter(Boolean)
    .join(' ');
}

/** Averages the input into `rate` samples per second, as 16-bit PCM. */
export function downsampleToPcm16(input: Float32Array, fromRate: number, rate: number): Int16Array {
  const ratio = fromRate / rate;
  const out = new Int16Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.max(start + 1, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    const sample = Math.max(-1, Math.min(1, sum / (end - start)));
    out[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return out;
}

/** A mono 16-bit WAV of PCM samples. */
export function pcm16Wav(samples: Int16Array, rate: number): Blob {
  const header = new DataView(new ArrayBuffer(44));
  const ascii = (at: number, text: string) =>
    [...text].forEach((char, i) => header.setUint8(at + i, char.charCodeAt(0)));
  ascii(0, 'RIFF');
  header.setUint32(4, 36 + samples.byteLength, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, rate, true);
  header.setUint32(28, rate * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  ascii(36, 'data');
  header.setUint32(40, samples.byteLength, true);
  return new Blob([header.buffer, samples.slice().buffer], { type: 'audio/wav' });
}

function base64(samples: Int16Array): string {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

const WORKLET = `registerProcessor('live-capture', class extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) this.port.postMessage(channel.slice(0));
    return true;
  }
});`;

/** What a finished live capture gives: the text, or the recording to send whole. */
export type LiveResult = { text: string } | { recording: Blob };

export interface LiveCapture {
  /** Stops listening and waits for the final text. */
  finish(): Promise<LiveResult>;
  /** Stops listening; nothing more is sent. */
  cancel(): void;
}

/**
 * Starts live words on an open microphone stream, or answers null when the
 * speech service has none (the caller records the usual way then).
 */
export async function startLiveCapture({
  stream,
  language,
  courseId,
  onWords,
}: {
  stream: MediaStream;
  language?: string;
  courseId?: string;
  onWords: (text: string) => void;
}): Promise<LiveCapture | null> {
  const runtime = speechRuntimeFor(courseId);
  let started: { id: string; sampleRate: number };
  try {
    started = await runtime.startLiveTranscription({
      body: language && language !== 'auto' ? { language } : {},
    });
  } catch (error) {
    if (speechErrorCode(error) === 'NOT_IMPLEMENTED') liveOff = true;
    else log.warn('Live words unavailable, recording instead:', error);
    return null;
  }

  const { id, sampleRate } = started;
  const context = new AudioContext();
  const heard: Int16Array[] = [];
  let pending: Int16Array[] = [];
  let failed = false;
  let stopped = false;
  let inFlight: Promise<void> = Promise.resolve();
  let last: LiveTranscript | null = null;

  const take = (frame: Float32Array) => {
    if (stopped) return;
    const pcm = downsampleToPcm16(frame, context.sampleRate, sampleRate);
    heard.push(pcm);
    pending.push(pcm);
  };

  const source = context.createMediaStreamSource(stream);
  let node: AudioNode;
  if (context.audioWorklet) {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    try {
      await context.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const worklet = new AudioWorkletNode(context, 'live-capture');
    worklet.port.onmessage = (event: MessageEvent<Float32Array>) => take(event.data);
    node = worklet;
  } else {
    // Older browsers without AudioWorklet.
    const processor = context.createScriptProcessor(4096, 1, 1);
    processor.onaudioprocess = (event) => take(event.inputBuffer.getChannelData(0).slice(0));
    node = processor;
  }
  source.connect(node);
  // Some browsers only pull audio through a node that reaches the output.
  const mute = context.createGain();
  mute.gain.value = 0;
  node.connect(mute).connect(context.destination);

  const takePending = (): Int16Array => {
    const limit = sampleRate * MAX_SEND_SAMPLES_SECONDS;
    const out: Int16Array[] = [];
    let size = 0;
    while (pending.length && size + pending[0].length <= limit) {
      size += pending[0].length;
      out.push(pending.shift()!);
    }
    const joined = new Int16Array(size);
    let at = 0;
    for (const part of out) {
      joined.set(part, at);
      at += part.length;
    }
    return joined;
  };

  const send = (finish: boolean) => {
    inFlight = inFlight.then(async () => {
      if (failed) return;
      const audio = takePending();
      if (!audio.length && !finish) return;
      try {
        const transcript = await runtime.continueLiveTranscription({
          id,
          body: { audio: base64(audio), ...(finish && !pending.length ? { finish: true } : {}) },
        });
        last = transcript;
        onWords(liveText(transcript));
      } catch (error) {
        failed = true;
        log.warn('Live words stopped, the recording is sent whole:', error);
      }
      // A long backlog left over at the finish goes in more requests.
      if (finish && pending.length) send(true);
    });
  };

  const timer = window.setInterval(() => send(false), SEND_EVERY_MS);

  const release = () => {
    stopped = true;
    window.clearInterval(timer);
    source.disconnect();
    node.disconnect();
    void context.close().catch(() => undefined);
  };

  return {
    async finish() {
      release();
      send(true);
      // A backlog left at the finish adds requests to the chain while it runs.
      for (let current = inFlight; ; current = inFlight) {
        await current;
        if (current === inFlight) break;
      }
      const done = last as LiveTranscript | null;
      if (!failed && done?.done) return { text: liveText(done) };
      const all = new Int16Array(heard.reduce((size, part) => size + part.length, 0));
      let at = 0;
      for (const part of heard) {
        all.set(part, at);
        at += part.length;
      }
      return { recording: pcm16Wav(all, sampleRate) };
    },
    cancel() {
      release();
      pending = [];
    },
  };
}
