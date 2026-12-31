/**
 * Live words: the open sentence while the learner speaks, and each finished
 * sentence in the speech service's better text. The service holds the audio;
 * the Runtime only remembers which service and owner each live transcription
 * belongs to, for as long as audio keeps coming.
 */
import { randomBytes } from 'node:crypto';

import { asrFetchSignal } from '@/lib/audio/asr-fetch-signal';
import {
  LiveASRError,
  liveASRUrl,
  sendLiveASR,
  startLiveASR,
  type LiveASRTranscript,
} from '@/lib/audio/asr-providers';
import type { ASRModelConfig, ASRProviderId } from '@/lib/audio/types';
import { createLogger } from '@/lib/logger';
import { addressed, hidingConnections, type CallConnection } from '@/lib/server/connection-text';
import type { OwnerPrincipal } from '@/lib/server/identity/types';
import { authorizeMediaModel } from '@/lib/server/model-config/media';
import { ModelAuthorizationError } from '@/lib/server/model-config/model-authorization';
import { findUnsafeNetworkTargetError } from '@/lib/server/ssrf-guard';
import type {
  ContinueLiveTranscriptionBody,
  LiveTranscriptionStarted,
  StartLiveTranscriptionBody,
} from '@/runtime/contract';

import { loggedFailure, resolutionRefusal, speechConnection, SpeechRefusal } from './speech-call';

const log = createLogger('LiveSpeech');

/** The service drops a live transcription after a minute without audio; so does this. */
const IDLE_MS = 60_000;
/** More open at once than a few pages would ever need. */
const MAX_OPEN = 32;

interface Open {
  ownerId: string;
  config: ASRModelConfig;
  service: CallConnection;
  remoteId: string;
  callId?: string;
  lastUsed: number;
  /** One request at a time reaches the service, in the order sent. */
  queue: Promise<unknown>;
}

const open = new Map<string, Open>();

function sweep(now: number) {
  for (const [id, entry] of open) if (now - entry.lastUsed > IDLE_MS) open.delete(id);
}

function refusalOf(error: unknown, fallback: string): SpeechRefusal {
  if (error instanceof SpeechRefusal) return error;
  const blocked = findUnsafeNetworkTargetError(error);
  if (blocked) return new SpeechRefusal(403, 'INVALID_URL', blocked.message);
  if (error instanceof LiveASRError) {
    if (error.status === 404 || error.status === 501) {
      return new SpeechRefusal(
        error.status,
        error.status === 404 ? 'NOT_FOUND' : 'NOT_IMPLEMENTED',
        fallback,
      );
    }
    if (error.status === 413) return new SpeechRefusal(413, 'ASR_INPUT_TOO_LARGE', error.message);
    if (error.status === 429) return new SpeechRefusal(429, 'RATE_LIMITED', error.message);
  }
  return new SpeechRefusal(
    502,
    'TRANSCRIPTION_FAILED',
    error instanceof Error ? error.message : String(error),
  );
}

export async function startLiveTranscription(
  principal: OwnerPrincipal,
  body: StartLiveTranscriptionBody,
  signal: AbortSignal,
): Promise<LiveTranscriptionStarted> {
  const connection = await speechConnection(principal, 'asr', { preview: body.preview });
  const config: ASRModelConfig = {
    providerId: connection.providerId as ASRProviderId,
    modelId: connection.modelId,
    language: body.language || 'auto',
    apiKey: connection.apiKey ?? '',
    baseUrl: connection.baseUrl,
    publicOnly: connection.userEndpoint,
    managed: connection.managed,
  };
  if (!liveASRUrl(config)) {
    throw new SpeechRefusal(501, 'NOT_IMPLEMENTED', 'The speech service has no live words');
  }
  const service = addressed('asr', connection.providerId, connection);
  try {
    authorizeMediaModel(connection, 'asr', connection.modelId);
    const now = Date.now();
    sweep(now);
    if (open.size >= MAX_OPEN) {
      throw new SpeechRefusal(429, 'RATE_LIMITED', 'Too many live transcriptions at once');
    }
    const started = await hidingConnections([service], () =>
      asrFetchSignal.run(signal, () => startLiveASR(config)),
    );
    const id = randomBytes(18).toString('base64url');
    open.set(id, {
      ownerId: principal.ownerId,
      config,
      service,
      remoteId: started.id,
      callId: started.callId,
      lastUsed: now,
      queue: Promise.resolve(),
    });
    return { id, sampleRate: started.sampleRate };
  } catch (error) {
    if (signal.aborted) throw error;
    if (error instanceof ModelAuthorizationError) throw await resolutionRefusal(error, 'asr');
    const refusal = refusalOf(error, 'The speech service has no live words');
    if (refusal.status >= 500 && refusal.status !== 501) {
      log.error(
        `Live transcription failed to start [provider=${connection.providerId}]:`,
        loggedFailure(error, []),
      );
    }
    throw refusal;
  }
}

export async function continueLiveTranscription(
  principal: OwnerPrincipal,
  id: string,
  body: ContinueLiveTranscriptionBody,
): Promise<LiveASRTranscript> {
  const now = Date.now();
  sweep(now);
  const entry = open.get(id);
  // Another owner's id answers as an unknown one.
  if (!entry || entry.ownerId !== principal.ownerId) {
    throw new SpeechRefusal(404, 'NOT_FOUND', 'No such live transcription');
  }
  entry.lastUsed = now;
  const pcm = Buffer.from(body.audio, 'base64');
  if (
    !/^[A-Za-z0-9+/]*={0,2}$/.test(body.audio) ||
    body.audio.length % 4 !== 0 ||
    pcm.byteLength % 2 !== 0
  ) {
    throw new SpeechRefusal(400, 'INVALID_REQUEST', 'The audio is not base64 16-bit PCM');
  }
  const finish = body.finish === true;
  if (!finish && pcm.byteLength === 0) {
    throw new SpeechRefusal(400, 'INVALID_REQUEST', 'Send audio, or finish');
  }
  // The page's request may end before the service answers: the audio still
  // counts, so the request to the service is not tied to the page's.
  const sent = entry.queue.then(() =>
    hidingConnections([entry.service], () =>
      sendLiveASR(entry.config, entry.remoteId, pcm, { finish, resume: entry.callId }),
    ),
  );
  entry.queue = sent.catch(() => undefined);
  try {
    const transcript = await sent;
    entry.lastUsed = Date.now();
    if (finish) open.delete(id);
    return transcript;
  } catch (error) {
    open.delete(id);
    const refusal = refusalOf(error, 'The live transcription ended');
    if (refusal.status >= 500) {
      log.error(
        `Live transcription failed [provider=${entry.config.providerId}]:`,
        loggedFailure(error, []),
      );
    }
    throw refusal;
  }
}

/** For tests: forget every live transcription. */
export function resetLiveTranscriptionsForTests() {
  open.clear();
}
