/**
 * Whether the browser's own speech recognition can actually run here.
 *
 * Chrome's `webkitSpeechRecognition` sends the audio to an online service, so
 * it only works where that service is built in and reachable. Brave exposes
 * the same API without the service: every attempt ends with a `network`
 * error. Treating it as unsupported tells the learner to pick a transcription
 * server instead of failing on every click.
 */
export function browserSpeechRecognitionUsable(win: Window = window): boolean {
  if (!win.SpeechRecognition && !win.webkitSpeechRecognition) return false;
  const nav = win.navigator as Navigator & { brave?: unknown };
  if (nav.brave !== undefined) return false;
  return true;
}

/**
 * Recognition errors that mean the browser's service is missing or out of
 * reach, not that the learner did something wrong. They are expected on many
 * setups, so they are logged as warnings (an error would raise the Next.js
 * dev overlay) and answered with a sentence that names the fix.
 */
export const BROWSER_SPEECH_SERVICE_ERRORS: ReadonlySet<string> = new Set([
  'network',
  'service-not-allowed',
  'language-not-supported',
]);
