/**
 * ASR (Automatic Speech Recognition) Provider Implementation
 *
 * Factory pattern for routing ASR requests to appropriate provider implementations.
 * Follows the same architecture as lib/ai/providers.ts for consistency.
 *
 * Currently Supported Providers:
 * - OpenAI Whisper: https://platform.openai.com/docs/guides/speech-to-text
 * - Browser Native: Web Speech API (https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API)
 * - Qwen ASR: https://bailian.console.aliyun.com/
 *
 * HOW TO ADD A NEW PROVIDER:
 *
 * 1. Add provider ID to ASRProviderId in lib/audio/types.ts
 *    Example: | 'assemblyai-asr'
 *
 * 2. Add provider configuration to lib/audio/constants.ts
 *    Example:
 *    'assemblyai-asr': {
 *      id: 'assemblyai-asr',
 *      name: 'AssemblyAI',
 *      requiresApiKey: true,
 *      defaultBaseUrl: 'https://api.assemblyai.com/v2',
 *      icon: '/assemblyai.svg',
 *      supportedLanguages: ['en', 'es', 'fr', 'de', 'auto'],
 *      supportedFormats: ['mp3', 'wav', 'flac', 'm4a']
 *    }
 *
 * 3. Implement provider function in this file
 *    Pattern: async function transcribeXxxASR(config, audioBuffer): Promise<ASRTranscriptionResult>
 *    - Handle Buffer/Blob conversion (see helper patterns below)
 *    - Build API request with audio data (FormData or base64)
 *    - Handle API authentication (apiKey, headers)
 *    - Convert language codes if needed
 *    - Return { text: string }
 *
 *    Example:
 *    async function transcribeAssemblyAIASR(
 *      config: ASRModelConfig,
 *      audioBuffer: Buffer | Blob
 *    ): Promise<ASRTranscriptionResult> {
 *      const baseUrl = config.baseUrl || ASR_PROVIDERS['assemblyai-asr'].defaultBaseUrl;
 *
 *      // Step 1: Upload audio file
 *      let blob: Blob;
 *      if (audioBuffer instanceof Buffer) {
 *        blob = new Blob([audioBuffer.buffer.slice(
 *          audioBuffer.byteOffset,
 *          audioBuffer.byteOffset + audioBuffer.byteLength
 *        ) as ArrayBuffer], { type: 'audio/webm' });
 *      } else {
 *        blob = audioBuffer;
 *      }
 *
 *      const uploadResponse = await fetch(`${baseUrl}/upload`, {
 *        method: 'POST',
 *        headers: {
 *          'authorization': config.apiKey!,
 *        },
 *        body: blob,
 *      });
 *
 *      if (!uploadResponse.ok) {
 *        throw new Error(`AssemblyAI upload error: ${uploadResponse.statusText}`);
 *      }
 *
 *      const { upload_url } = await uploadResponse.json();
 *
 *      // Step 2: Request transcription
 *      const transcriptResponse = await fetch(`${baseUrl}/transcript`, {
 *        method: 'POST',
 *        headers: {
 *          'authorization': config.apiKey!,
 *          'Content-Type': 'application/json',
 *        },
 *        body: JSON.stringify({
 *          audio_url: upload_url,
 *          language_code: config.language === 'auto' ? undefined : config.language,
 *        }),
 *      });
 *
 *      const { id } = await transcriptResponse.json();
 *
 *      // Step 3: Poll for completion
 *      while (true) {
 *        const statusResponse = await fetch(`${baseUrl}/transcript/${id}`, {
 *          headers: { 'authorization': config.apiKey! },
 *        });
 *        const result = await statusResponse.json();
 *
 *        if (result.status === 'completed') {
 *          return { text: result.text || '' };
 *        } else if (result.status === 'error') {
 *          throw new Error(`AssemblyAI error: ${result.error}`);
 *        }
 *
 *        await new Promise(resolve => setTimeout(resolve, 1000));
 *      }
 *    }
 *
 * 4. Add case to transcribeAudio() switch statement
 *    case 'assemblyai-asr':
 *      return await transcribeAssemblyAIASR(config, audioBuffer);
 *
 * 5. Add i18n translations in lib/i18n.ts
 *    providerAssemblyAIASR: { zh: 'AssemblyAI 语音识别', en: 'AssemblyAI ASR' }
 *
 * Buffer/Blob Conversion Patterns:
 *
 * Pattern 1: Buffer to Blob (for FormData)
 *   const blob = new Blob([
 *     audioBuffer.buffer.slice(audioBuffer.byteOffset, audioBuffer.byteOffset + audioBuffer.byteLength) as ArrayBuffer
 *   ], { type: 'audio/webm' });
 *
 * Pattern 2: Buffer to base64 (for JSON API)
 *   let base64Audio: string;
 *   if (audioBuffer instanceof Buffer) {
 *     base64Audio = audioBuffer.toString('base64');
 *   } else {
 *     const arrayBuffer = await audioBuffer.arrayBuffer();
 *     base64Audio = Buffer.from(arrayBuffer).toString('base64');
 *   }
 *
 * Pattern 3: Buffer/Blob to File (for Vercel AI SDK)
 *   let audioFile: File;
 *   if (audioBuffer instanceof Buffer) {
 *     const arrayBuffer = audioBuffer.buffer.slice(...) as ArrayBuffer;
 *     const blob = new Blob([arrayBuffer], { type: 'audio/webm' });
 *     audioFile = new File([blob], 'audio.webm', { type: 'audio/webm' });
 *   } else {
 *     audioFile = new File([audioBuffer], 'audio.webm', { type: 'audio/webm' });
 *   }
 *
 * Error Handling Patterns:
 * - Always validate API key if requiresApiKey is true
 * - Throw descriptive errors for API failures
 * - Include response.statusText or error messages from API
 * - For client-only providers (browser-native), throw error directing to client-side usage
 * - Handle polling/async APIs with proper timeout and error checking
 *
 * API Call Patterns:
 * - Multipart to /audio/transcriptions: OpenAI and compatible providers
 * - FormData: For providers expecting multipart/form-data (most providers)
 * - Base64: For providers expecting JSON with base64 audio (Qwen, DashScope)
 * - Upload + Poll: For async providers (AssemblyAI, Deepgram batch)
 */

import 'server-only';
import { oggDurationSeconds } from '@/lib/media/ogg-duration';

import type { ASRModelConfig } from './types';
import { isCustomASRProvider } from './types';
import { ASR_PROVIDERS } from './constants';
import { asrFetchSignal } from '@/lib/audio/asr-fetch-signal';
import {
  DEEPSEEK_TOOLS_DEFAULT_BASE_URL,
  deepseekToolsEndpoint,
} from '@/lib/web-search/deepseek-endpoint';
import { audioEndpointPolicy, audioProviderFetch } from '@/lib/server/audio-provider-fetch';
import { acceptedServiceCallId, runServiceCall } from '@/lib/server/service-calls/scope';

/**
 * A request to the speech service that ends with the call it belongs to: when
 * the caller of a transcription goes away, or an extraction is out of time.
 */
const asrFetch: typeof audioProviderFetch = (url, init, policy) =>
  audioProviderFetch(url, { ...init, signal: asrFetchSignal.getStore() }, policy);

/**
 * Result of ASR transcription
 */

/**
 * The audio is valid but exceeds a provider's documented per-request limit
 * (size or duration). Its message is written for the end user, so the
 * transcription route returns it as is instead of a generic failure.
 */
export class ASRInputLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ASRInputLimitError';
  }
}

export interface ASRTranscriptionResult {
  text: string;
}

/**
 * Transcribe audio using specified ASR provider
 */
export function transcribeAudio(
  config: ASRModelConfig,
  audioBuffer: Buffer | Blob,
): Promise<ASRTranscriptionResult> {
  return runServiceCall({ kind: 'asr', purpose: 'transcription' }, () =>
    transcribeWithProvider(config, audioBuffer),
  );
}

async function transcribeWithProvider(
  config: ASRModelConfig,
  audioBuffer: Buffer | Blob,
): Promise<ASRTranscriptionResult> {
  const provider = ASR_PROVIDERS[config.providerId as keyof typeof ASR_PROVIDERS];

  // Validate API key if required (only for built-in providers with known config)
  if (provider?.requiresApiKey && !config.apiKey) {
    throw new Error(`API key required for ASR provider: ${config.providerId}`);
  }

  switch (config.providerId) {
    case 'openai-whisper':
      return await transcribeOpenAIWhisper(config, audioBuffer);

    case 'browser-native':
      throw new Error('Browser Native ASR must be handled client-side using useBrowserASR hook');

    case 'qwen-asr':
      return await transcribeQwenASR(config, audioBuffer);

    case 'azure-asr':
      return await transcribeAzureASR(config, audioBuffer);

    case 'funasr-asr':
      return await transcribeWavOpenAICompatibleASR(config, audioBuffer, 'funasr-asr', 'FunASR');

    case 'lemonade-asr':
      return await transcribeWavOpenAICompatibleASR(
        config,
        audioBuffer,
        'lemonade-asr',
        'Lemonade',
      );

    case 'xiaomi-asr':
      return await transcribeXiaomiASR(config, audioBuffer);

    case 'deepseek-asr':
      return await transcribeDeepSeekASR(config, audioBuffer);

    case 'cohere-asr':
      // Local vLLM server: plain OpenAI-compatible multipart transcription.
      // Defaults come from the provider entry (model `cohere`, no API key).
      return await transcribeCustomOpenAICompatibleASR(
        {
          ...config,
          modelId: config.modelId || ASR_PROVIDERS['cohere-asr'].defaultModelId,
          baseUrl: config.baseUrl || ASR_PROVIDERS['cohere-asr'].defaultBaseUrl,
        },
        audioBuffer,
      );

    default:
      if (isCustomASRProvider(config.providerId)) {
        return await transcribeCustomOpenAICompatibleASR(config, audioBuffer);
      }
      throw new Error(`Unsupported ASR provider: ${config.providerId}`);
  }
}

// Some compatible servers repeat a language delimiter between segments, even
// inside a word. Match only the complete delimiter so spoken language names stay intact.
function compatibleTranscriptText(text: unknown): string {
  if (typeof text !== 'string') return '';
  const cleaned = text.replace(/language\s+[A-Za-z]+(?:-[A-Za-z]+)?\s*<asr_text>/g, '');
  return cleaned === text ? text : cleaned.trim();
}

/**
 * WAV-only OpenAI-compatible multipart transcription.
 *
 * Used by local providers whose transcription endpoint accepts WAV and JSON.
 */
async function transcribeWavOpenAICompatibleASR(
  config: ASRModelConfig,
  audioBuffer: Buffer | Blob,
  providerId: 'funasr-asr' | 'lemonade-asr',
  providerName: string,
): Promise<ASRTranscriptionResult> {
  const baseUrl = (config.baseUrl || ASR_PROVIDERS[providerId].defaultBaseUrl || '').replace(
    /\/$/,
    '',
  );

  const audioBlob = await toAudioBlob(audioBuffer);
  if (!(await isWavAudio(audioBlob))) {
    throw new Error(
      `${providerName} ASR currently supports WAV input only. Recordings should be converted to WAV before upload.`,
    );
  }

  const formData = new FormData();
  formData.set('file', audioBlob, 'audio.wav');
  formData.set('model', config.modelId || ASR_PROVIDERS[providerId].defaultModelId);
  formData.set('response_format', 'json');
  if (config.language && config.language !== 'auto') {
    formData.set('language', config.language);
  }

  const response = await asrFetch(
    `${baseUrl}/audio/transcriptions`,
    {
      method: 'POST',
      headers: getOptionalBearerAuthHeaders(config.apiKey),
      body: formData,
    },
    audioEndpointPolicy(config),
  );

  if (!response.ok) {
    const errorText = await response.text().catch(() => response.statusText);
    if (errorText.includes('audio is empty') || errorText.includes('too short')) {
      return { text: '' };
    }
    throw new Error(`${providerName} ASR API error: ${errorText || response.statusText}`);
  }

  const data = await response.json();
  return { text: compatibleTranscriptText(data.text) };
}

async function toAudioBlob(audioBuffer: Buffer | Blob): Promise<Blob> {
  if (audioBuffer instanceof Blob) {
    return audioBuffer;
  }
  if (audioBuffer instanceof Buffer) {
    const arrayBuffer = audioBuffer.buffer.slice(
      audioBuffer.byteOffset,
      audioBuffer.byteOffset + audioBuffer.byteLength,
    ) as ArrayBuffer;
    return new Blob([arrayBuffer], { type: detectWavBuffer(audioBuffer) ? 'audio/wav' : '' });
  }
  throw new Error('Invalid audio buffer type');
}

async function isWavAudio(blob: Blob): Promise<boolean> {
  if (blob.type.includes('audio/wav') || blob.type.includes('audio/x-wav')) {
    return true;
  }

  if (blob instanceof File && /\.wav$/i.test(blob.name)) {
    return true;
  }

  const header = await blob.slice(0, 12).arrayBuffer();
  return detectWavBytes(new Uint8Array(header));
}

function detectWavBuffer(buffer: Buffer): boolean {
  return (
    buffer.byteLength >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WAVE'
  );
}

function detectWavBytes(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.slice(8, 12)) === 'WAVE'
  );
}

function getOptionalBearerAuthHeaders(apiKey?: string): Record<string, string> {
  const key = apiKey?.trim();
  return key ? { Authorization: `Bearer ${key}` } : {};
}

/**
 * Custom OpenAI-compatible ASR transcription via raw fetch.
 *
 * Used by OpenAI Whisper and all `custom-asr-*` providers (e.g. SiliconFlow, LocalAI, etc.).
 *
 * It reads the answer itself, so provider responses with extra fields (e.g. SiliconFlow's `segments` array)
 * are NOT rejected by the SDK's strict response-schema validation.  Only
 * `data.text` is extracted, making it tolerant of any OpenAI-compatible
 * provider that returns additional fields beyond the standard spec.
 */
async function transcribeCustomOpenAICompatibleASR(
  config: ASRModelConfig,
  audioBuffer: Buffer | Blob,
): Promise<ASRTranscriptionResult> {
  const baseUrl = (config.baseUrl || '').replace(/\/$/, '');
  if (!baseUrl) {
    throw new Error('Custom ASR provider requires a base URL (e.g. https://api.siliconflow.cn/v1)');
  }

  // Build a Blob with a sensible content-type so the remote API can detect
  // the audio format without relying on a file extension.
  let audioBlob: Blob;
  if (audioBuffer instanceof Blob) {
    audioBlob = audioBuffer;
  } else {
    const arrayBuffer = audioBuffer.buffer.slice(
      audioBuffer.byteOffset,
      audioBuffer.byteOffset + audioBuffer.byteLength,
    ) as ArrayBuffer;
    // Local media extraction supplies WAV chunks as Buffers. Match the MIME
    // type to their RIFF/WAVE header; keep WebM as the recording fallback.
    audioBlob = new Blob([arrayBuffer], {
      type: detectWavBuffer(audioBuffer) ? 'audio/wav' : 'audio/webm',
    });
  }

  // Most OpenAI-compatible transcription endpoints treat `model` as a
  // required field.  Custom providers have no built-in default, so we
  // require the caller to supply one and fail fast with a clear message
  // rather than sending a request that will almost certainly return a 400.
  if (!config.modelId?.trim()) {
    throw new Error(
      'Custom ASR provider requires a model ID (e.g. FunAudioLLM/SenseVoiceSmall). ' +
        'Please set the model in the provider settings.',
    );
  }

  const formData = new FormData();
  // Use 'file' key — required by the OpenAI audio/transcriptions spec.
  formData.set('file', audioBlob, (await isWavAudio(audioBlob)) ? 'audio.wav' : 'audio.webm');
  formData.set('model', config.modelId);
  formData.set('response_format', 'json');
  if (config.language && config.language !== 'auto') {
    formData.set('language', config.language);
  }

  const response = await asrFetch(
    `${baseUrl}/audio/transcriptions`,
    {
      method: 'POST',
      headers: getOptionalBearerAuthHeaders(config.apiKey),
      body: formData,
    },
    audioEndpointPolicy(config),
  );

  if (!response.ok) {
    const errorText = await response.text().catch(() => response.statusText);
    if (errorText.includes('audio is empty') || errorText.includes('too short')) {
      return { text: '' };
    }
    throw new Error(
      `Custom ASR API error (${response.status}): ${errorText || response.statusText}`,
    );
  }

  // Only extract `text` — extra provider-specific fields (e.g. SiliconFlow's
  // `segments`, `duration`, `usage`) are intentionally ignored so that strict
  // schema validators in the SDK never see them.
  const data = await response.json();
  return { text: compatibleTranscriptText(data.text) };
}

/**
 * OpenAI Whisper and OpenAI-compatible transcription: one multipart request to
 * `/audio/transcriptions`, asking for plain JSON.
 */
async function transcribeOpenAIWhisper(
  config: ASRModelConfig,
  audioBuffer: Buffer | Blob,
): Promise<ASRTranscriptionResult> {
  const modelId = config.modelId || ASR_PROVIDERS['openai-whisper'].defaultModelId;
  const baseUrl = config.baseUrl || ASR_PROVIDERS['openai-whisper'].defaultBaseUrl;
  return transcribeCustomOpenAICompatibleASR({ ...config, modelId, baseUrl }, audioBuffer);
}

/**
 * Qwen ASR implementation (DashScope API - Qwen3 ASR Flash)
 */
async function transcribeQwenASR(
  config: ASRModelConfig,
  audioBuffer: Buffer | Blob,
): Promise<ASRTranscriptionResult> {
  const baseUrl = config.baseUrl || ASR_PROVIDERS['qwen-asr'].defaultBaseUrl;

  // Convert audio to base64
  let base64Audio: string;
  if (audioBuffer instanceof Buffer) {
    base64Audio = audioBuffer.toString('base64');
  } else if (audioBuffer instanceof Blob) {
    const arrayBuffer = await audioBuffer.arrayBuffer();
    base64Audio = Buffer.from(arrayBuffer).toString('base64');
  } else {
    throw new Error('Invalid audio buffer type');
  }

  // Build request body
  const requestBody: Record<string, unknown> = {
    model: config.modelId || ASR_PROVIDERS['qwen-asr'].defaultModelId,
    input: {
      messages: [
        {
          role: 'user',
          content: [
            {
              audio: `data:audio/wav;base64,${base64Audio}`,
            },
          ],
        },
      ],
    },
  };

  // Add language parameter in asr_options if specified (optional - improves accuracy for known languages)
  // If language is uncertain or mixed, don't specify (auto-detect)
  if (config.language && config.language !== 'auto') {
    requestBody.parameters = {
      asr_options: {
        language: config.language,
      },
    };
  }

  const response = await asrFetch(
    `${baseUrl}/services/aigc/multimodal-generation/generation`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json; charset=utf-8',
        'X-DashScope-Audio-Format': 'wav',
      },
      body: JSON.stringify(requestBody),
    },
    audioEndpointPolicy(config),
  );

  if (!response.ok) {
    const errorText = await response.text().catch(() => response.statusText);
    // "The audio is empty" — treat as no speech detected
    if (errorText.includes('audio is empty') || errorText.includes('InvalidParameter')) {
      return { text: '' };
    }
    throw new Error(`Qwen ASR API error: ${errorText}`);
  }

  const data = await response.json();

  // Check for transcription result in response
  // Qwen3 ASR returns OpenAI-compatible format:
  // { output: { choices: [{ message: { content: [{ text: "transcribed text" }] } }] } }
  if (
    !data.output?.choices ||
    !Array.isArray(data.output.choices) ||
    data.output.choices.length === 0
  ) {
    throw new Error(`Qwen ASR error: No choices in response. Response: ${JSON.stringify(data)}`);
  }

  const firstChoice = data.output.choices[0];
  const messageContent = firstChoice?.message?.content;

  if (!Array.isArray(messageContent) || messageContent.length === 0) {
    // Empty content typically means audio was too short or contained no speech
    return { text: '' };
  }

  // Extract text from first content item
  const transcribedText = messageContent[0]?.text || '';
  return { text: transcribedText };
}

/**
 * The URL an Azure base URL is sent to: the regional API host, the
 * transcribe path, and the default `api-version` when none is set.
 */
function azureTranscriptionUrl(rawBaseUrl: string): URL {
  let endpoint = rawBaseUrl.replace(/\/+$/, '');
  if (/\.stt\.speech\.microsoft\.com$/i.test(endpoint)) {
    endpoint = endpoint.replace(/\.stt\.speech\.microsoft\.com$/i, '.api.cognitive.microsoft.com');
  }
  if (!/\/speechtotext\/transcriptions:transcribe/i.test(endpoint)) {
    endpoint = `${endpoint}/speechtotext/transcriptions:transcribe`;
  }
  const url = new URL(endpoint);
  if (!url.searchParams.get('api-version')) {
    url.searchParams.set('api-version', '2025-10-15');
  }
  return url;
}

/**
 * The URL a provider's requests are sent to, where that differs from its
 * configured base URL (today only Azure's). A base URL a request could not
 * be sent to is returned unchanged.
 */
export function asrRequestUrl(providerId: string, baseUrl: string | undefined): string | undefined {
  if (providerId !== 'azure-asr' || !baseUrl || baseUrl.includes('{region}')) return baseUrl;
  try {
    return azureTranscriptionUrl(baseUrl).toString();
  } catch {
    return baseUrl;
  }
}

/**
 * Azure STT implementation (Fast Transcription REST API)
 * https://learn.microsoft.com/azure/ai-services/speech-service/fast-transcription-create
 */
async function transcribeAzureASR(
  config: ASRModelConfig,
  audioBuffer: Buffer | Blob,
): Promise<ASRTranscriptionResult> {
  const rawBaseUrl = config.baseUrl || ASR_PROVIDERS['azure-asr'].defaultBaseUrl!;

  if (!rawBaseUrl || rawBaseUrl.includes('{region}')) {
    throw new Error('Azure STT base URL must include a real region');
  }

  const url = azureTranscriptionUrl(rawBaseUrl);

  let audioBlob: Blob;
  if (audioBuffer instanceof Blob) {
    audioBlob = audioBuffer;
  } else {
    audioBlob = new Blob([audioBuffer as unknown as BlobPart], { type: 'audio/webm' });
  }

  const formData = new FormData();
  formData.append('audio', audioBlob, 'recording.webm');

  const localeMap: Record<string, string> = {
    en: 'en-US',
    zh: 'zh-CN',
    ja: 'ja-JP',
    ko: 'ko-KR',
    de: 'de-DE',
    fr: 'fr-FR',
    es: 'es-ES',
    it: 'it-IT',
    pt: 'pt-BR',
    ru: 'ru-RU',
    ar: 'ar-SA',
    hi: 'hi-IN',
  };

  if (config.language && config.language !== 'auto') {
    const locale = localeMap[config.language] || config.language;
    formData.append('definition', JSON.stringify({ locales: [locale] }));
  }

  const response = await asrFetch(
    url.toString(),
    {
      method: 'POST',
      headers: { 'Ocp-Apim-Subscription-Key': config.apiKey! },
      body: formData,
    },
    audioEndpointPolicy(config),
  );

  if (!response.ok) {
    const errorText = await response.text().catch(() => response.statusText);
    throw new Error(`Azure STT error (${response.status}): ${errorText}`);
  }

  const data = (await response.json()) as {
    combinedPhrases?: Array<{ text?: string }>;
    phrases?: Array<{ text?: string }>;
  };

  const combinedText = data.combinedPhrases
    ?.map((p) => p.text || '')
    .filter(Boolean)
    .join(' ');
  const phraseText = data.phrases
    ?.map((p) => p.text || '')
    .filter(Boolean)
    .join(' ');

  return { text: combinedText || phraseText || '' };
}

/**
 * Xiaomi MiMo ASR transcription.
 *
 * MiMo ASR reuses the chat/completions protocol rather than OpenAI's
 * /audio/transcriptions: the audio sample rides inside a user message as an
 * `input_audio` data-URL part (the documented wav/mp3 only, base64,
 * <= 10 MB encoded), the language hint goes in `asr_options`, and the
 * transcript comes back as the assistant message's plain text content.
 */
/** MiMo documents a 10 MB cap on the base64-encoded input_audio payload. */
const MAX_XIAOMI_ASR_ENCODED_BYTES = 10 * 1024 * 1024;

async function transcribeXiaomiASR(
  config: ASRModelConfig,
  audioBuffer: Buffer | Blob,
): Promise<ASRTranscriptionResult> {
  const baseUrl = (config.baseUrl || ASR_PROVIDERS['xiaomi-asr'].defaultBaseUrl || '').replace(
    /\/+$/,
    '',
  );

  const audioBlob = await toAudioBlob(audioBuffer);
  const bytes = new Uint8Array(await audioBlob.arrayBuffer());
  // The bytes decide, never the client-declared Content-Type: a WebM or
  // corrupt upload claiming to be WAV must be refused here, not forwarded.
  const mimeType = resolveXiaomiASRAudioMime(bytes);
  if (!mimeType) {
    throw new Error(
      'Xiaomi MiMo ASR supports wav/mp3 audio only (browser recordings are transcoded to WAV client-side before upload).',
    );
  }
  const base64 = Buffer.from(bytes).toString('base64');
  // MiMo documents a 10 MB cap on the base64-encoded input_audio payload.
  // Browser recordings expand into uncompressed WAV, so long dictations hit
  // this here with a clear message instead of an opaque provider error.
  if (base64.length > MAX_XIAOMI_ASR_ENCODED_BYTES) {
    // 48 kHz mono WAV is ~96 KB/s raw (~125 KB/s once base64-encoded), so
    // roughly 80 seconds of speech already reaches the documented 10 MB
    // input_audio ceiling.
    throw new Error(
      `Xiaomi MiMo ASR audio exceeds the documented 10 MB input_audio limit ` +
        `(${Math.round(base64.length / 1024 / 1024)} MB encoded). Shorten the audio.`,
    );
  }

  const response = await asrFetch(
    `${baseUrl}/chat/completions`,
    {
      method: 'POST',
      headers: {
        ...getOptionalBearerAuthHeaders(config.apiKey),
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({
        model: config.modelId || ASR_PROVIDERS['xiaomi-asr'].defaultModelId,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'input_audio',
                input_audio: { data: `data:${mimeType};base64,${base64}` },
              },
            ],
          },
        ],
        ...(config.language && config.language !== 'auto'
          ? { asr_options: { language: config.language } }
          : {}),
      }),
    },
    audioEndpointPolicy(config),
  );

  if (!response.ok) {
    const errorText = await response.text().catch(() => response.statusText);
    throw new Error(`Xiaomi MiMo ASR API error: ${errorText || response.statusText}`);
  }

  const data = await response.json();
  const text = data?.choices?.[0]?.message?.content;
  return { text: typeof text === 'string' ? text : '' };
}

/**
 * The mime types MiMo ASR accepts — the documented wav and mp3 only — detected
 * from the bytes rather than trusted from the recording's declared type.
 * Anything else (flac, mp4, ogg, ...) is rejected locally here.
 */
function resolveXiaomiASRAudioMime(bytes: Uint8Array): string | null {
  // RIFF....WAVE
  if (
    bytes.length > 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45
  ) {
    return 'audio/wav';
  }
  // The layer bits must be nonzero: ADTS AAC shares the MPEG sync word
  // (FF F1 / FF F9 ...) but always carries layer 00, so without this check
  // an unsupported AAC upload is mislabeled as MP3 and sent to the provider.
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && (bytes[1] & 0x06) !== 0) {
    return 'audio/mp3';
  }
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return 'audio/mp3';
  return null;
}

/** DeepSeek ASR takes at most 8 MiB of audio per request. */
const MAX_DEEPSEEK_ASR_BYTES = 8 * 1024 * 1024;
/** DeepSeek ASR takes at most 120 seconds of audio per request. */
export const MAX_DEEPSEEK_ASR_SECONDS = 120;

/**
 * DeepSeek ASR (POST /v1/tools/asr).
 *
 * The whole file goes up in one multipart `file` field and the complete
 * transcript comes back as `{ request_id, text, duration_ms }`. The service
 * accepts 16-bit PCM WAV or Ogg Opus only (browser recordings are transcoded
 * to WAV client-side, server media chunks are already WAV), at most 8 MiB and
 * 120 seconds; there is no model or language parameter (the language is
 * detected from the audio) and no streaming. Audio over the limits is refused
 * here with a clear message instead of an opaque provider error; server-side
 * media extraction keeps its chunks under the cap (`maxChunkSeconds`).
 */
async function transcribeDeepSeekASR(
  config: ASRModelConfig,
  audioBuffer: Buffer | Blob,
): Promise<ASRTranscriptionResult> {
  const endpoint = deepseekToolsEndpoint(
    config.baseUrl ||
      ASR_PROVIDERS['deepseek-asr'].defaultBaseUrl ||
      DEEPSEEK_TOOLS_DEFAULT_BASE_URL,
    'asr',
  );

  const audioBlob = await toAudioBlob(audioBuffer);
  const bytes = new Uint8Array(await audioBlob.arrayBuffer());
  // The bytes decide, never the declared Content-Type.
  const format = deepseekASRFormat(bytes);
  if (!format) {
    throw new Error(
      'DeepSeek ASR accepts 16-bit PCM WAV or Ogg Opus audio only (browser recordings are converted to WAV before upload).',
    );
  }
  if (bytes.byteLength > MAX_DEEPSEEK_ASR_BYTES) {
    throw new ASRInputLimitError(
      `DeepSeek ASR accepts at most 8 MiB of audio per request ` +
        `(${(bytes.byteLength / 1024 / 1024).toFixed(1)} MiB). Record a shorter clip.`,
    );
  }
  let seconds: number | null;
  if (format === 'wav') {
    seconds = wavDurationSeconds(bytes);
    if (seconds === null) {
      throw new Error('DeepSeek ASR accepts 16-bit PCM WAV only; this WAV is not 16-bit PCM.');
    }
  } else {
    // Unreadable Ogg timing is left to the service to judge.
    seconds = oggDurationSeconds(bytes);
  }
  if (seconds !== null && seconds > MAX_DEEPSEEK_ASR_SECONDS) {
    throw new ASRInputLimitError(
      `DeepSeek ASR accepts at most ${MAX_DEEPSEEK_ASR_SECONDS} seconds of audio per request ` +
        `(${Math.ceil(seconds)} s). Record a shorter clip.`,
    );
  }

  const formData = new FormData();
  formData.set(
    'file',
    new Blob([bytes], { type: format === 'wav' ? 'audio/wav' : 'audio/ogg' }),
    format === 'wav' ? 'audio.wav' : 'audio.ogg',
  );

  const response = await asrFetch(
    endpoint,
    {
      method: 'POST',
      headers: getOptionalBearerAuthHeaders(config.apiKey),
      body: formData,
    },
    audioEndpointPolicy(config),
  );

  if (!response.ok) {
    const errorText = await response.text().catch(() => response.statusText);
    let message = errorText || response.statusText;
    try {
      const parsed = JSON.parse(errorText) as { error?: { message?: string } | string };
      const error = parsed.error;
      message = (typeof error === 'string' ? error : error?.message) || message;
    } catch {
      // Keep the raw text for non-JSON errors.
    }
    throw new Error(`DeepSeek ASR API error (${response.status}): ${message}`);
  }

  const data = (await response.json()) as { text?: unknown; error?: { message?: string } };
  if (data?.error) {
    throw new Error(`DeepSeek ASR API error: ${data.error.message || 'request failed'}`);
  }
  return { text: typeof data?.text === 'string' ? data.text : '' };
}

/** The container DeepSeek ASR accepts that the bytes are, if any. */
function deepseekASRFormat(bytes: Uint8Array): 'wav' | 'ogg' | null {
  if (detectWavBytes(bytes)) return 'wav';
  // "OggS" capture pattern.
  if (
    bytes.byteLength >= 4 &&
    bytes[0] === 0x4f &&
    bytes[1] === 0x67 &&
    bytes[2] === 0x67 &&
    bytes[3] === 0x53
  ) {
    return 'ogg';
  }
  return null;
}

/**
 * Seconds of audio in a 16-bit PCM WAV, from its fmt chunk's byte rate and the
 * data that follows the data chunk header (a streamed WAV may declare the
 * placeholder size 0xFFFFFFFF, so the bytes present bound it). Null when the
 * file is not 16-bit PCM or has no readable fmt/data chunks.
 */
function wavDurationSeconds(bytes: Uint8Array): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (start: number) => String.fromCharCode(...bytes.subarray(start, start + 4));
  let offset = 12;
  let byteRate = 0;
  while (offset + 8 <= bytes.byteLength) {
    const id = ascii(offset);
    const size = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (id === 'fmt ') {
      if (size < 16 || start + 16 > bytes.byteLength) return null;
      const format = view.getUint16(start, true);
      const bitsPerSample = view.getUint16(start + 14, true);
      // 1 = PCM; 0xFFFE = WAVE_FORMAT_EXTENSIBLE, which still carries PCM samples.
      if ((format !== 1 && format !== 0xfffe) || bitsPerSample !== 16) return null;
      byteRate = view.getUint32(start + 8, true);
    } else if (id === 'data') {
      if (!byteRate) return null;
      return Math.min(size, bytes.byteLength - start) / byteRate;
    }
    if (size === 0xffffffff) return null;
    offset = start + size + (size % 2);
  }
  return null;
}

// Re-export from constants for convenience
export { getAllASRProviders, getASRProvider, getASRSupportedLanguages } from './constants';

/**
 * Live words: the protocol of `services/cohere-asr/live.py`, for a provider
 * whose entry names a `livePath`. The service streams the open sentence and
 * replaces each finished one with its better text; every answer is the whole
 * utterance so far.
 */
export interface LiveASRTranscript {
  segments: Array<{ text: string; final: boolean }>;
  partial: string;
  done: boolean;
}

/** The service refused a live request; `status` is its HTTP status. */
export class LiveASRError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'LiveASRError';
  }
}

/** The address of a provider's live words, or undefined when it has none. */
export function liveASRUrl(config: ASRModelConfig): string | undefined {
  const provider = ASR_PROVIDERS[config.providerId as keyof typeof ASR_PROVIDERS];
  if (!provider?.livePath) return undefined;
  const baseUrl = (config.baseUrl || provider.defaultBaseUrl || '').replace(/\/$/, '');
  return baseUrl ? `${baseUrl}${provider.livePath}` : undefined;
}

async function liveRequest<T>(
  config: ASRModelConfig,
  path: string,
  init: RequestInit,
  resume?: string,
): Promise<{ answer: T; callId?: string }> {
  const base = liveASRUrl(config);
  if (!base) throw new LiveASRError(501, `${config.providerId} has no live words`);
  return runServiceCall({ kind: 'asr', purpose: 'live-transcription', resume }, async () => {
    const response = await asrFetch(
      `${base}${path}`,
      { ...init, headers: { ...getOptionalBearerAuthHeaders(config.apiKey), ...init.headers } },
      audioEndpointPolicy(config),
    );
    if (!response.ok) {
      const text = await response.text().catch(() => response.statusText);
      throw new LiveASRError(response.status, `Live ASR error (${response.status}): ${text}`);
    }
    return { answer: (await response.json()) as T, callId: acceptedServiceCallId() };
  });
}

/** Opens a live transcription at the service; its id there and the service call it is. */
export async function startLiveASR(
  config: ASRModelConfig,
): Promise<{ id: string; sampleRate: number; callId?: string }> {
  const language = config.language && config.language !== 'auto' ? config.language : undefined;
  const { answer, callId } = await liveRequest<{ id?: unknown; sample_rate?: unknown }>(
    config,
    '',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(language ? { language } : {}),
    },
  );
  if (typeof answer.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(answer.id)) {
    throw new LiveASRError(502, 'The live service answered without a usable id');
  }
  const sampleRate = typeof answer.sample_rate === 'number' ? answer.sample_rate : 16000;
  return { id: answer.id, sampleRate, callId };
}

/** Sends 16-bit PCM (possibly none) and, with `finish`, ends the utterance. */
export async function sendLiveASR(
  config: ASRModelConfig,
  id: string,
  pcm: Uint8Array,
  { finish, resume }: { finish: boolean; resume?: string },
): Promise<LiveASRTranscript> {
  const at = `/${encodeURIComponent(id)}`;
  if (pcm.byteLength > 0) {
    const { answer } = await liveRequest<LiveASRTranscript>(
      config,
      at,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: new Blob([pcm as Uint8Array<ArrayBuffer>]),
      },
      resume,
    );
    if (!finish) return liveTranscript(answer);
  } else if (!finish) {
    throw new LiveASRError(400, 'Nothing to send');
  }
  const { answer } = await liveRequest<LiveASRTranscript>(
    config,
    `${at}/finish`,
    { method: 'POST' },
    resume,
  );
  return liveTranscript(answer);
}

/** Only the fields the protocol names, so a service cannot pass anything else on. */
function liveTranscript(answer: unknown): LiveASRTranscript {
  const value = (answer ?? {}) as Partial<LiveASRTranscript>;
  const segments = Array.isArray(value.segments) ? value.segments : [];
  return {
    segments: segments.map((segment) => ({
      text: typeof segment?.text === 'string' ? segment.text : '',
      final: segment?.final === true,
    })),
    partial: typeof value.partial === 'string' ? value.partial : '',
    done: value.done === true,
  };
}
