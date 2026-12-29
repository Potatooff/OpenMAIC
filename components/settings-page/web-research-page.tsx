'use client';

/**
 * The Web research page: web search and web fetch together. A preset or
 * provider that covers both (Firecrawl, Jina, …) is shown as one shared
 * account card with two capability rows; everything else gets its own
 * card. Panels are the existing WebSearchSettings / WebFetchSettings.
 */
import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';

import { useI18n } from '@/lib/hooks/use-i18n';
import type { ApplyChange, ModelSettingsView } from '@/lib/model-settings/client';
import type { ServiceEntry } from '@/lib/model-settings/services';
import { WebFetchSettings } from '@/components/settings/web-fetch-settings';
import { WebSearchSettings } from '@/components/settings/web-search-settings';
import { ServerSettingsGate } from '@/components/settings/server-settings';
import { entryName, registryInfoFor } from '@/components/settings/service-display';
import { addableEntries, configuredEntries } from './configured-entries';
import { StatusPill } from './provider-card';

interface ResearchGroup {
  key: string;
  search?: ServiceEntry;
  fetch?: ServiceEntry;
}

export function groupEntries(search: ServiceEntry[], fetch: ServiceEntry[]): ResearchGroup[] {
  const groups = new Map<string, ResearchGroup>();
  const keyOf = (entry: ServiceEntry) => entry.provider?.id ?? entry.preset?.id ?? entry.id;
  for (const entry of search) {
    const key = keyOf(entry);
    const group = groups.get(key) ?? { key };
    group.search = entry;
    groups.set(key, group);
  }
  for (const entry of fetch) {
    const key = keyOf(entry);
    const group = groups.get(key) ?? { key };
    group.fetch = entry;
    groups.set(key, group);
  }
  return [...groups.values()];
}

function CapabilityRow({
  view,
  apply,
  capability,
  entry,
}: {
  view: ModelSettingsView;
  apply: ApplyChange;
  capability: 'webSearch' | 'webFetch';
  entry: ServiceEntry;
}) {
  const { t } = useI18n();
  const requiresApiKey = registryInfoFor(view, capability).requiresApiKey(entry.registryId);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-n-ink">
          {t(
            capability === 'webSearch'
              ? 'settings.page.webResearch.search'
              : 'settings.page.webResearch.fetch',
          )}
          <span className="ml-2 text-[13px] font-normal text-n-ink-2">
            {entryName(entry, capability, t)}
          </span>
        </p>
        <StatusPill entry={entry} requiresApiKey={requiresApiKey} />
      </div>
      {capability === 'webSearch' ? (
        <WebSearchSettings view={view} apply={apply} entry={entry} />
      ) : (
        <WebFetchSettings view={view} apply={apply} entry={entry} />
      )}
    </div>
  );
}

/**
 * Groups from entries that exist (deployment/workspace, plus keyless
 * templates): each capability is filtered on its own, then grouped, so a
 * shared-account preset still renders as one card with two rows.
 */
export function configuredResearchGroups(view: ModelSettingsView): ResearchGroup[] {
  return groupEntries(
    configuredEntries(view, 'webSearch'),
    configuredEntries(view, 'webFetch'),
  );
}

/** Keyed preset templates kept behind the Add affordance, grouped the same way. */
export function addableResearchGroups(view: ModelSettingsView): ResearchGroup[] {
  return groupEntries(addableEntries(view, 'webSearch'), addableEntries(view, 'webFetch'));
}

function ResearchGroupCard({
  view,
  apply,
  group,
  testId,
}: {
  view: ModelSettingsView;
  apply: ApplyChange;
  group: ResearchGroup;
  testId: string;
}) {
  const { t } = useI18n();
  const shared = !!group.search && !!group.fetch;
  const first = group.search ?? group.fetch!;
  return (
    <section data-testid={testId} className="space-y-5 rounded-lg border border-n-line p-4">
      {shared && (
        <p className="text-[13px] text-n-ink-2">
          {t('settings.page.webResearch.sharedAccount', {
            name: entryName(first, 'webSearch', t),
          })}
        </p>
      )}
      {group.search && (
        <CapabilityRow view={view} apply={apply} capability="webSearch" entry={group.search} />
      )}
      {group.fetch && (
        <CapabilityRow view={view} apply={apply} capability="webFetch" entry={group.fetch} />
      )}
    </section>
  );
}

function WebResearchContent({ view, apply }: { view: ModelSettingsView; apply: ApplyChange }) {
  const { t } = useI18n();
  const groups = useMemo(() => configuredResearchGroups(view), [view]);
  const addableGroups = useMemo(() => addableResearchGroups(view), [view]);
  const [showAdd, setShowAdd] = useState(false);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-sm leading-relaxed text-n-ink-2">
          {t('settings.page.webResearch.subtitle')}
        </p>
        {addableGroups.length > 0 && (
          <button
            type="button"
            aria-expanded={showAdd}
            data-testid="settings-web-research-add"
            onClick={() => setShowAdd((value) => !value)}
            className="inline-flex items-center gap-1 rounded-full border border-n-line px-3 py-1.5 text-[13px] text-n-ink-2 transition-colors hover:bg-n-hover hover:text-n-ink"
          >
            <Plus className="size-3.5" />
            {t('settings.page.webResearch.addProvider')}
          </button>
        )}
      </div>
      {groups.length === 0 && !showAdd && (
        <p className="text-[13px] text-n-ink-2">{t('settings.page.webResearch.empty')}</p>
      )}
      {groups.map((group) => (
        <ResearchGroupCard
          key={group.key}
          view={view}
          apply={apply}
          group={group}
          testId={`settings-web-research-${group.key}`}
        />
      ))}
      {showAdd && addableGroups.length > 0 && (
        <div className="space-y-4">
          <p className="text-[13px] font-medium text-n-ink">
            {t('settings.page.webResearch.addProvider')}
          </p>
          {addableGroups.map((group) => (
            <ResearchGroupCard
              key={group.key}
              view={view}
              apply={apply}
              group={group}
              testId={`settings-web-research-add-${group.key}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function WebResearchPage() {
  return (
    <ServerSettingsGate>
      {(view, apply) => <WebResearchContent view={view} apply={apply} />}
    </ServerSettingsGate>
  );
}
