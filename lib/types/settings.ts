/**
 * Sections of the settings dialog. Model Services and Course
 * Model show the workspace's model configuration, which lives on the server;
 * Skills and General are the user's own. The Model Services tabs keep their
 * own values (`providers`, `image`, ...) so an opener can go straight to one.
 */
export type SettingsSection =
  | 'sandbox'
  | 'general'
  | 'providers'
  | 'tts'
  | 'asr'
  | 'pdf'
  | 'image'
  | 'video'
  | 'web-fetch'
  | 'web-search'
  | 'skills'
  | 'course-models'
  | 'model-services';

/** The settings sections where users manage their model providers. */
export type ProviderSettingsSection = 'model-services';

/**
 * The full-page Settings sections (the `/settings?section=` values).
 * Legacy `SettingsSection` values map onto these in
 * `components/settings-page/sections.ts`.
 */
export type SettingsPageSection =
  | 'models'
  | 'voice'
  | 'documents'
  | 'web-research'
  | 'skills'
  | 'sandbox'
  | 'appearance';
