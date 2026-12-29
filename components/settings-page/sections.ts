/**
 * The full-page Settings navigation: which sections exist, which legacy
 * deep-link values map onto them, and which ones this workspace may see.
 *
 * Gating follows the same rules the dialog used: `settingsSections` /
 * `shape.ts` decide whether a capability can change anything, Skills needs
 * the agent runtime, and Sandbox needs the server's sandbox-settings probe.
 * Models and Appearance are always listed: Models stays read-only when the
 * administrator fixed everything, and Appearance is the user's own.
 */
import type { SettingsPageSection, SettingsSection } from '@/lib/types/settings';
import type { ModelSettingsView } from '@/lib/model-settings/client';
import { capabilityEditable, settingsSections } from '@/lib/model-settings/shape';

export const SETTINGS_PAGE_SECTIONS: readonly SettingsPageSection[] = [
  'models',
  'voice',
  'documents',
  'web-research',
  'skills',
  'sandbox',
  'appearance',
];

export interface ResolvedSection {
  section: SettingsPageSection;
  /** `course-models` deep links land on Models with Advanced open. */
  advanced: boolean;
}

const LEGACY: Record<string, ResolvedSection> = {
  providers: { section: 'models', advanced: false },
  'model-services': { section: 'models', advanced: false },
  'course-models': { section: 'models', advanced: true },
  tts: { section: 'voice', advanced: false },
  asr: { section: 'voice', advanced: false },
  pdf: { section: 'documents', advanced: false },
  'web-fetch': { section: 'web-research', advanced: false },
  'web-search': { section: 'web-research', advanced: false },
  skills: { section: 'skills', advanced: false },
  sandbox: { section: 'sandbox', advanced: false },
  general: { section: 'appearance', advanced: false },
  image: { section: 'models', advanced: false },
  video: { section: 'models', advanced: false },
};

/** Map a `?section=` value (current or legacy) onto a page section. */
export function resolveSettingsSection(
  raw: string | null | undefined,
  advancedFlag?: string | null,
): ResolvedSection {
  if (raw && (SETTINGS_PAGE_SECTIONS as readonly string[]).includes(raw)) {
    return { section: raw as SettingsPageSection, advanced: advancedFlag === '1' };
  }
  if (raw && LEGACY[raw]) return LEGACY[raw];
  return { section: 'models', advanced: advancedFlag === '1' };
}

/** Map a legacy `SettingsSection` (e.g. from the generation toolbar) onto a page section. */
export function legacySectionToPage(section: SettingsSection | undefined): ResolvedSection {
  return section ? resolveSettingsSection(section) : { section: 'models', advanced: false };
}

export function settingsPageHref(section: SettingsPageSection, advanced = false): string {
  return `/settings?section=${section}${advanced ? '&advanced=1' : ''}`;
}

export interface SectionGates {
  skillsAvailable: boolean;
  sandboxAvailable: boolean;
}

/**
 * The sections to list. While the model view has not loaded, everything
 * except Skills/Sandbox (whose probes decide) is listed; each page shows
 * its own loading state. In the `admin` shape every capability page is
 * hidden — Models stays, read-only.
 */
export function visibleSettingsSections(
  view: ModelSettingsView | null,
  gates: SectionGates,
): SettingsPageSection[] {
  if (!view) {
    return SETTINGS_PAGE_SECTIONS.filter(
      (id) =>
        (id !== 'skills' || gates.skillsAvailable) && (id !== 'sandbox' || gates.sandboxAvailable),
    );
  }
  const sections = settingsSections(view);
  const capabilityVisible = (capability: 'tts' | 'asr' | 'document' | 'webFetch' | 'webSearch') =>
    sections.shape !== 'admin' &&
    (capabilityEditable(view, capability) || sections.modelServices.includes(capability));
  return SETTINGS_PAGE_SECTIONS.filter((id) => {
    switch (id) {
      case 'models':
      case 'appearance':
        return true;
      case 'voice':
        return capabilityVisible('tts') || capabilityVisible('asr');
      case 'documents':
        return capabilityVisible('document');
      case 'web-research':
        return capabilityVisible('webSearch') || capabilityVisible('webFetch');
      case 'skills':
        return gates.skillsAvailable;
      case 'sandbox':
        return gates.sandboxAvailable;
    }
  });
}
