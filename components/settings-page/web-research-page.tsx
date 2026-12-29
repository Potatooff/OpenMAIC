'use client';

/**
 * The Web research page: web search and web fetch together. A preset or
 * provider that covers both (Firecrawl, Jina, …) is shown as one shared
 * account card with two capability rows; everything else gets its own
 * card. Panels are the existing WebSearchSettings / WebFetchSettings.
 */
import { useMemo } from 'react';

import { useI18n } from '@/lib/hooks/use-i18n';
import type { ApplyChange, ModelSettingsView } from '@/lib/model-settings/client';
import { serviceEntries, type ServiceEntry } from '@/lib/model-settings/services';
import { WebFetchSettings } from '@/components/settings/web-fetch-settings';
import { WebSearchSettings } from '@/components/settings/web-search-settings';
import { ServerSettingsGate } from '@/components/settings/server-settings';
import { entryName, registryIdsFor, registryInfoFor } from '@/components/settings/service-display';
import { StatusPill } from './provider-card';

interface ResearchGroup {
  key: string;
  search?: ServiceEntry;
  fetch?: ServiceEntry;
}

function groupEntries(search: ServiceEntry[], fetch: ServiceEntry[]): ResearchGroup[] {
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

function WebResearchContent({ view, apply }: { view: ModelSettingsView; apply: ApplyChange }) {
  const { t } = useI18n();
  const groups = useMemo(
    () =>
      groupEntries(
        serviceEntries(view, 'webSearch', registryIdsFor(view, 'webSearch')),
        serviceEntries(view, 'webFetch', registryIdsFor(view, 'webFetch')),
      ),
    [view],
  );
  return (
    <div className="space-y-6">
      <p className="text-sm leading-relaxed text-n-ink-2">
        {t('settings.page.webResearch.subtitle')}
      </p>
      {groups.map((group) => {
        const shared = !!group.search && !!group.fetch;
        const first = group.search ?? group.fetch!;
        return (
          <section
            key={group.key}
            data-testid={`settings-web-research-${group.key}`}
            className="space-y-5 rounded-lg border border-n-line p-4"
          >
            {shared && (
              <p className="text-[13px] text-n-ink-2">
                {t('settings.page.webResearch.sharedAccount', {
                  name: entryName(first, 'webSearch', t),
                })}
              </p>
            )}
            {group.search && (
              <CapabilityRow
                view={view}
                apply={apply}
                capability="webSearch"
                entry={group.search}
              />
            )}
            {group.fetch && (
              <CapabilityRow view={view} apply={apply} capability="webFetch" entry={group.fetch} />
            )}
          </section>
        );
      })}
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
