import { useState, useRef, useCallback, useEffect } from 'react';
import type { ASRProviderId } from '@/lib/audio/types';
import { speechErrorCode, transcribeRecording } from '@/lib/speech-client';
import { normalizeASRUploadAudio } from '@/lib/audio/wav-utils';
import { loadModelCapabilities } from '@/lib/model-settings/capabilities';
import { createLogger } from '@/lib/logger';
import { useI18n } from '@/lib/hooks/use-i18n';
import { errorText } from '@/lib/i18n/error-text';
import {
  BROWSER_SPEECH_SERVICE_ERRORS,
  browserSpeechRecognitionUsable,
} from '@/lib/audio/browser-speech';
import { liveCapable, startLiveCapture, type LiveCapture } from '@/lib/audio/live-capture';

const log = createLogger('AudioRecorder');

/** The sentence of a failed transcription. The codes speak of the model service, so few apply. */
function transcriptionFailureText(t: (key: string) => string, error: unknown): string {
  const code = speechErrorCode(error);
  if (code === 'ASR_INPUT_TOO_LARGE') return t('voice.error.tooLarge');
  return errorText(t, code, 'voice.error.failed');
}

/** What the browser's own recognition says by the error it reports. */
const RECOGNITION_ERRORS: Readonly<Record<string, string>> = {
  'no-speech': 'voice.error.noSpeech',
  'audio-capture': 'voice.error.noMicrophone',
  'not-allowed': 'voice.error.microphoneDenied',
  // The browser's online service is missing, blocked or out of reach: the
  // sentence names the fix (a transcription server in Settings).
  'service-not-allowed': 'voice.error.network',
  'language-not-supported': 'voice.error.network',
  network: 'voice.error.network',
};

/**
 * The provider the workspace's asr slot resolves to (its registry id), and the
 * user's language for it. The provider, model and key are the server's.
 */
async function asrSetup(locale: string): Promise<{
  providerId: ASRProviderId;
  modelId?: string;
  language: string;
} | null> {
  const [{ asr }, { useSettingsStore, resolveASRLanguage }] = await Promise.all([
    loadModelCapabilities(),
    import('@/lib/store/settings'),
  ]);
  if (!asr) return null;
  const providerId = asr.registryId as ASRProviderId;
  return {
    providerId,
    modelId: asr.modelId,
    language: resolveASRLanguage(providerId, useSettingsStore.getState().asrLanguage, locale),
  };
}

// Window.SpeechRecognition / webkitSpeechRecognition have minimal constructor
// declarations in types/web-speech.d.ts; this hook casts the richer instance.

export interface UseAudioRecorderOptions {
  onTranscription?: (text: string, attribution?: { callId: string }) => void;
  /** Called with a sentence in the user's language. */
  onError?: (error: string) => void;
  /** When true and using browser-native ASR, recognition stays active until explicitly stopped. */
  continuous?: boolean;
  /** The recorder is part of an open course, which its transcriptions belong to. */
  inCourse?: boolean;
  /**
   * Extra fields for the server transcription request, for example to relate
   * it to the caller's context. They are sent as its `metadata`. The latest
   * value is read when a recording is uploaded. At most 16 entries, names up to
   * 64 characters, values up to 256: entries over a limit are left out, and the
   * recording is still transcribed. Browser-native recognition sends no
   * request, so it does not use them.
   */
  transcriptionFields?: Readonly<Record<string, string>>;
}

export function useAudioRecorder(options: UseAudioRecorderOptions = {}) {
  const {
    onTranscription,
    onError,
    continuous = false,
    inCourse = false,
    transcriptionFields,
  } = options;
  const { locale, t } = useI18n();
  const localeRef = useRef(locale);
  const tRef = useRef(t);
  useEffect(() => {
    localeRef.current = locale;
    tRef.current = t;
  }, [locale, t]);
  const transcriptionFieldsRef = useRef(transcriptionFields);
  useEffect(() => {
    transcriptionFieldsRef.current = transcriptionFields;
  }, [transcriptionFields]);

  const [isStarting, setIsStarting] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  /** The words heard so far, while a service with live words listens. */
  const [liveWords, setLiveWords] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Web Speech API not typed
  const speechRecognitionRef = useRef<any>(null);
  // Synchronous lock to prevent rapid re-entry (React state updates are async)
  const busyRef = useRef(false);
  const mountedRef = useRef(false);
  const sessionRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const transcriptionAbortRef = useRef<AbortController | null>(null);
  const liveRef = useRef<LiveCapture | null>(null);

  const isCurrentSession = useCallback(
    (session: number) => mountedRef.current && sessionRef.current === session,
    [],
  );

  const clearRecordingTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // Resource-only cleanup: safe during unmount, without uploading or updating state.
  const releaseResources = useCallback(() => {
    clearRecordingTimer();
    transcriptionAbortRef.current?.abort();
    transcriptionAbortRef.current = null;
    liveRef.current?.cancel();
    liveRef.current = null;
    const recognition = speechRecognitionRef.current;
    speechRecognitionRef.current = null;
    if (recognition) {
      recognition.onstart = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      try {
        recognition.abort();
      } catch {
        // An already-ended recognizer must not prevent the remaining cleanup.
      }
    }
    const mediaRecorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (mediaRecorder) {
      mediaRecorder.ondataavailable = null;
      mediaRecorder.onstop = null;
      try {
        if (mediaRecorder.state !== 'inactive') mediaRecorder.stop();
      } catch {
        // Always release the tracks even if the recorder has already stopped.
      }
    }
    const stream = streamRef.current ?? mediaRecorder?.stream;
    streamRef.current = null;
    stream?.getTracks().forEach((track) => track.stop());
    audioChunksRef.current = [];
    busyRef.current = false;
  }, [clearRecordingTimer]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sessionRef.current += 1;
      releaseResources();
    };
  }, [releaseResources]);

  // Send audio to server for transcription
  const transcribeAudio = useCallback(
    async (audioBlob: Blob, session: number) => {
      if (!isCurrentSession(session)) return;
      const controller = new AbortController();
      transcriptionAbortRef.current = controller;
      setIsProcessing(true);

      try {
        // The asr slot names the provider and model on the server; the
        // upload format and the language follow the provider it resolves to.
        // onstop 持有开始录音时的回调；转录时读取最新语言，避免录音期间切换界面后仍用旧值。
        const setup = typeof window !== 'undefined' ? await asrSetup(localeRef.current) : null;
        const { blob, fileName } = setup
          ? await normalizeASRUploadAudio(setup.providerId, audioBlob, setup.modelId)
          : { blob: audioBlob, fileName: 'recording.webm' };

        const courseId = inCourse
          ? (await import('@/lib/store/stage')).useStageStore.getState().stage?.id
          : undefined;
        if (!isCurrentSession(session)) return;
        // The contract has no `callId`: a host that serves the request may add one.
        const result: { text: string; callId?: unknown } = await transcribeRecording(
          blob,
          { fileName, language: setup?.language, metadata: transcriptionFieldsRef.current },
          controller.signal,
          courseId,
        );
        if (isCurrentSession(session)) {
          if (typeof result.callId === 'string' && result.callId)
            onTranscription?.(result.text, { callId: result.callId });
          else onTranscription?.(result.text);
        }
      } catch (error) {
        if (!isCurrentSession(session) || controller.signal.aborted) return;
        log.error('Transcription error:', error);
        onError?.(transcriptionFailureText(tRef.current, error));
      } finally {
        if (isCurrentSession(session)) {
          transcriptionAbortRef.current = null;
          busyRef.current = false;
          setIsProcessing(false);
          setRecordingTime(0);
          setLiveWords('');
        }
      }
    },
    [onTranscription, onError, isCurrentSession],
  );

  // Stop a live capture: its text when it held, else the recording sent whole.
  const finishLive = useCallback(
    async (capture: LiveCapture, session: number) => {
      setIsProcessing(true);
      const result = await capture.finish();
      if (!isCurrentSession(session)) return;
      if ('recording' in result) {
        await transcribeAudio(result.recording, session);
        return;
      }
      onTranscription?.(result.text);
      busyRef.current = false;
      setIsProcessing(false);
      setRecordingTime(0);
      setLiveWords('');
    },
    [isCurrentSession, onTranscription, transcribeAudio],
  );

  // Start recording
  const startRecording = useCallback(async () => {
    // Synchronous lock — React state is async so isRecording may be stale
    if (!mountedRef.current || busyRef.current) return;
    const session = ++sessionRef.current;
    busyRef.current = true;
    setIsStarting(true);
    try {
      // Get current ASR configuration
      if (typeof window !== 'undefined') {
        // Nothing to record with when the asr slot is off or unassigned.
        const setup = await asrSetup(locale);
        if (!isCurrentSession(session)) return;
        if (!setup) {
          // Release the lock: a later click (once speech input is set up) must work.
          busyRef.current = false;
          setIsStarting(false);
          onError?.(tRef.current('voice.error.notConfigured'));
          return;
        }
        const asrLanguage = setup.language;

        // Use browser native ASR if configured
        if (setup.providerId === 'browser-native') {
          // Check that the browser's recognition exists and has its online
          // service (Brave ships the API without it).
          if (!browserSpeechRecognitionUsable()) {
            busyRef.current = false;
            setIsStarting(false);
            onError?.(tRef.current('voice.error.unsupported'));
            return;
          }

          const SpeechRecognitionCtor = (window.SpeechRecognition ||
            window.webkitSpeechRecognition)!;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Web Speech API instance shape isn't in lib.dom
          const recognition: any = new SpeechRecognitionCtor();

          recognition.lang = asrLanguage;
          recognition.continuous = continuous;
          recognition.interimResults = false;

          recognition.onstart = () => {
            if (!isCurrentSession(session)) return;
            setIsStarting(false);
            setIsRecording(true);
            setRecordingTime(0);

            // Start timer
            timerRef.current = setInterval(() => {
              setRecordingTime((prev) => prev + 1);
            }, 1000);
          };

          recognition.onresult = (event: {
            resultIndex: number;
            results: {
              [index: number]: {
                isFinal: boolean;
                [index: number]: { transcript: string };
              };
              length: number;
            };
          }) => {
            if (!isCurrentSession(session)) return;
            let transcript = '';
            for (let i = event.resultIndex; i < event.results.length; i++) {
              const result = event.results[i];
              if (result.isFinal && result[0]?.transcript) {
                transcript += result[0].transcript;
              }
            }
            if (transcript) {
              onTranscription?.(transcript);
            }
          };

          recognition.onerror = (event: { error: string }) => {
            if (!isCurrentSession(session)) return;
            setIsProcessing(false);
            setIsStarting(false);
            if (BROWSER_SPEECH_SERVICE_ERRORS.has(event.error) || event.error === 'no-speech') {
              log.warn('Speech recognition unavailable:', event.error);
            } else if (event.error !== 'aborted') {
              log.error('Speech recognition error:', event.error);
            }

            if (event.error === 'aborted') {
              // Non-fatal: caused by our own cancel/stop logic or rapid toggle
              busyRef.current = false;
              setIsRecording(false);
              setRecordingTime(0);
              if (timerRef.current) {
                clearInterval(timerRef.current);
                timerRef.current = null;
              }
              return;
            }

            onError?.(
              tRef.current(
                Object.hasOwn(RECOGNITION_ERRORS, event.error)
                  ? RECOGNITION_ERRORS[event.error]
                  : 'voice.error.failed',
              ),
            );
            busyRef.current = false;
            setIsRecording(false);
            setRecordingTime(0);
            if (timerRef.current) {
              clearInterval(timerRef.current);
              timerRef.current = null;
            }
          };

          recognition.onend = () => {
            if (!isCurrentSession(session)) return;
            speechRecognitionRef.current = null;
            setIsProcessing(false);
            setIsStarting(false);
            busyRef.current = false;
            setIsRecording(false);
            setRecordingTime(0);
            if (timerRef.current) {
              clearInterval(timerRef.current);
              timerRef.current = null;
            }
          };

          speechRecognitionRef.current = recognition;
          recognition.start();
          return;
        }
      }

      // Use MediaRecorder for server-side ASR
      // Request microphone permission
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!isCurrentSession(session)) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;

      // A service with live words hears the audio as it comes.
      const setup = await asrSetup(localeRef.current);
      if (setup && liveCapable(setup.providerId)) {
        const courseId = inCourse
          ? (await import('@/lib/store/stage')).useStageStore.getState().stage?.id
          : undefined;
        const capture = await startLiveCapture({
          stream,
          language: setup.language,
          courseId,
          onWords: (words) => {
            if (isCurrentSession(session)) setLiveWords(words);
          },
        }).catch((error: unknown) => {
          log.warn('Live words could not start:', error);
          return null;
        });
        if (!isCurrentSession(session)) {
          capture?.cancel();
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        if (capture) {
          liveRef.current = capture;
          setIsStarting(false);
          setIsRecording(true);
          setRecordingTime(0);
          timerRef.current = setInterval(() => {
            setRecordingTime((prev) => prev + 1);
          }, 1000);
          return;
        }
      }

      // Create MediaRecorder
      const mediaRecorder = new MediaRecorder(stream, {
        mimeType: 'audio/webm',
      });

      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        if (isCurrentSession(session) && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = async () => {
        // Stop all audio tracks
        stream.getTracks().forEach((track) => track.stop());
        if (!isCurrentSession(session)) return;
        streamRef.current = null;
        mediaRecorderRef.current = null;
        clearRecordingTimer();
        setIsRecording(false);

        // Merge audio chunks
        const audioBlob = new Blob(audioChunksRef.current, {
          type: 'audio/webm',
        });

        // Send to server for transcription
        await transcribeAudio(audioBlob, session);
      };

      // Start recording
      mediaRecorder.start();
      setIsStarting(false);
      setIsRecording(true);
      setRecordingTime(0);

      // Start timer
      timerRef.current = setInterval(() => {
        setRecordingTime((prev) => prev + 1);
      }, 1000);
    } catch (error) {
      if (!isCurrentSession(session)) return;
      releaseResources();
      setIsStarting(false);
      setIsRecording(false);
      setIsProcessing(false);
      log.error('Failed to start recording:', error);
      const denied = error instanceof DOMException && error.name === 'NotAllowedError';
      onError?.(tRef.current(denied ? 'voice.error.microphoneDenied' : 'voice.error.noMicrophone'));
    }
  }, [
    onTranscription,
    onError,
    transcribeAudio,
    continuous,
    locale,
    isCurrentSession,
    releaseResources,
    clearRecordingTimer,
    inCourse,
  ]);

  // Explicit stop preserves the final transcription; cancellation discards it.
  const stopRecording = useCallback(() => {
    const capture = liveRef.current;
    if (capture) {
      liveRef.current = null;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setIsRecording(false);
      clearRecordingTimer();
      void finishLive(capture, sessionRef.current);
      return;
    }
    if (speechRecognitionRef.current) {
      setIsProcessing(true);
      speechRecognitionRef.current.stop();
      setIsStarting(false);
      setIsRecording(false);
      clearRecordingTimer();
      return;
    }
    const mediaRecorder = mediaRecorderRef.current;
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      mediaRecorder.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      setIsRecording(false);
      setIsProcessing(true);
      clearRecordingTimer();
    }
  }, [clearRecordingTimer, finishLive]);

  const cancelRecording = useCallback(() => {
    sessionRef.current += 1;
    releaseResources();
    if (mountedRef.current) {
      setIsStarting(false);
      setIsRecording(false);
      setIsProcessing(false);
      setRecordingTime(0);
      setLiveWords('');
    }
  }, [releaseResources]);

  return {
    isStarting,
    isRecording,
    isProcessing,
    recordingTime,
    liveWords,
    startRecording,
    stopRecording,
    cancelRecording,
  };
}
