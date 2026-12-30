'use client';

/**
 * The Voice page: Narration (TTS) and Voice input (ASR), reusing the
 * existing TTSSettings / ASRSettings panels over the entries of each
 * capability. Classroom voice (chat) lives on the Models page — this
 * page is spoken narration and voice input only.
 */
import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';

import { useI18n } from '@/lib/hooks/use-i18n';
import { findSlot, type ApplyChange, type ModelSettingsView } from '@/lib/model-settings/client';
import type { ServiceEntry } from '@/lib/model-settings/services';
import { cn } from '@/lib/utils';
import { ASRSettings } from '@/components/settings/asr-settings';
import { ServerSettingsGate } from '@/components/settings/server-settings';
import { entryName } from '@/components/settings/service-display';
import { addableEntries, configuredEntries } from './configured-entries';
import { TTSSettings } from '@/components/settings/tts-settings';

/**
 * Cloud ASR services this deployment does not offer: voice input is local
 * (Poet Native ASR, browser-native). They stay usable when declared in
 * openmaic.yml, but are not offered as workspace add-ons.
 */
const CLOUD_ASR_REGISTRY_IDS = new Set([
  'openai-whisper',
  'qwen-asr',
  'azure-asr',
  'xiaomi-asr',
  'deepseek-asr',
]);

/** Cloud TTS services this deployment does not offer: narration is local
 * (browser-native, Lemonade, VoxCPM) or declared in openmaic.yml. */
const CLOUD_TTS_REGISTRY_IDS = new Set([
  'openai-tts',
  'azure-tts',
  'glm-tts',
  'qwen-tts',
  'doubao-tts',
  'elevenlabs-tts',
  'minimax-tts',
  'xiaomi-tts',
  'deepseek-tts',
  'google-tts',
]);

function CapabilitySection({
  view,
  apply,
  capability,
  titleKey,
  descKey,
  Panel,
}: {
  view: ModelSettingsView;
  apply: ApplyChange;
  capability: 'tts' | 'asr';
  titleKey: string;
  descKey: string;
  Panel: typeof TTSSettings;
}) {
  const { t } = useI18n();
  const entries = useMemo(() => configuredEntries(view, capability), [view, capability]);
  const addable = useMemo(
    () =>
      addableEntries(view, capability).filter(
        (item) =>
          (capability !== 'asr' || !CLOUD_ASR_REGISTRY_IDS.has(item.registryId)) &&
          (capability !== 'tts' || !CLOUD_TTS_REGISTRY_IDS.has(item.registryId)),
      ),
    [view, capability],
  );
  const all = useMemo(() => [...entries, ...addable], [entries, addable]);
  const [selected, setSelected] = useState<string | undefined>(undefined);
  const [showAdd, setShowAdd] = useState(false);
  const entry: ServiceEntry | undefined =
    all.find((item) => item.id === selected) ??
    entries.find(
      (item) =>
        item.provider &&
        findSlot(view, capability)?.effective.status === 'assigned' &&
        (findSlot(view, capability)?.effective as { providerId?: string }).providerId === item.id,
    ) ??
    entries[0];
  return (
    <section aria-label={t(titleKey)}>
      <h2 className="text-sm font-semibold text-n-ink">{t(titleKey)}</h2>
      <p className="mt-1 text-[13px] leading-relaxed text-n-ink-2">{t(descKey)}</p>
      <div className="mt-3 flex flex-wrap items-center gap-1" role="tablist" aria-label={t(titleKey)}>
        {entries.map((item) => (
          <button
            key={item.id}
            role="tab"
            aria-selected={entry?.id === item.id}
            data-testid={`settings-voice-entry-${capability}-${item.id}`}
            onClick={() => setSelected(item.id)}
            className={cn(
              'rounded-full px-3 py-1.5 text-[13px] transition-colors',
              entry?.id === item.id
                ? 'bg-n-gray-bg font-medium text-n-ink'
                : 'text-n-ink-2 hover:bg-n-hover hover:text-n-ink',
            )}
          >
            {entryName(item, capability, t)}
          </button>
        ))}
        {addable.length > 0 && (
          <button
            type="button"
            aria-expanded={showAdd}
            data-testid={`settings-voice-add-${capability}`}
            onClick={() => setShowAdd((value) => !value)}
            className="inline-flex items-center gap-1 rounded-full border border-n-line px-3 py-1.5 text-[13px] text-n-ink-2 transition-colors hover:bg-n-hover hover:text-n-ink"
          >
            <Plus className="size-3.5" />
            {t('settings.page.voice.addProvider')}
          </button>
        )}
      </div>
      {showAdd && addable.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1" aria-label={t('settings.page.voice.addProvider')}>
          {addable.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`settings-voice-add-entry-${capability}-${item.id}`}
              onClick={() => {
                setSelected(item.id);
                setShowAdd(false);
              }}
              className="rounded-full px-3 py-1.5 text-[13px] text-n-ink-2 transition-colors hover:bg-n-hover hover:text-n-ink"
            >
              {entryName(item, capability, t)}
            </button>
          ))}
        </div>
      )}
      {entries.length === 0 && !entry && (
        <p className="mt-3 text-[13px] text-n-ink-2">{t('settings.page.voice.empty')}</p>
      )}
      {entry && (
        <div className="mt-4 rounded-lg border border-n-line p-4">
          <Panel view={view} apply={apply} entry={entry} />
        </div>
      )}
    </section>
  );
}

export function VoicePage() {
  const { t } = useI18n();
  return (
    <ServerSettingsGate>
      {(view, apply) => (
        <div className="space-y-8">
          <p className="text-sm leading-relaxed text-n-ink-2">
            {t('settings.page.voice.subtitle')}
          </p>
          <CapabilitySection
            view={view}
            apply={apply}
            capability="tts"
            titleKey="settings.page.voice.narration"
            descKey="settings.page.voice.narrationDesc"
            Panel={TTSSettings}
          />
          <CapabilitySection
            view={view}
            apply={apply}
            capability="asr"
            titleKey="settings.page.voice.voiceInput"
            descKey="settings.page.voice.voiceInputDesc"
            Panel={ASRSettings}
          />
        </div>
      )}
    </ServerSettingsGate>
  );
}
