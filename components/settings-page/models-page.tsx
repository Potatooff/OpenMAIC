'use client';

import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/hooks/use-i18n';
import type { ApplyChange, ModelSettingsView } from '@/lib/model-settings/client';
import { serviceEntries, type ServiceEntry } from '@/lib/model-settings/services';
import { canAddService } from '@/lib/model-settings/shape';
import { AddProviderDialog } from '@/components/settings/add-provider-dialog';
import { ServerSettingsGate } from '@/components/settings/server-settings';
import { registryIdsFor } from '@/components/settings/service-display';
import { AdvancedSlots } from './advanced-slots';
import { ProviderAccordionCard } from './provider-card';
import { ROLES, RolePickerCard } from './role-picker';
import { llmChildrenDiverge } from './status';

/**
 * The Models page: three role pickers, then Providers, then Advanced.
 * Role pickers write only their own slot; provider cards save keys and
 * server addresses as you go.
 */
/**
 * Providers that actually exist (deployment or workspace). Unconfigured
 * preset templates (states 'available' and 'server-only') are not cards —
 * they are reachable through Add a server, so listing them here is bloat.
 */
export function configuredChatEntries(view: ModelSettingsView): ServiceEntry[] {
  return serviceEntries(view, 'chat', registryIdsFor(view, 'chat')).filter(
    (entry) => entry.state === 'deployment' || entry.state === 'workspace',
  );
}

export function ModelsPage({ openAdvanced = false }: { openAdvanced?: boolean }) {
  return (
    <ServerSettingsGate>
      {(view, apply) => <ModelsContent view={view} apply={apply} openAdvanced={openAdvanced} />}
    </ServerSettingsGate>
  );
}

function ModelsContent({
  view,
  apply,
  openAdvanced,
}: {
  view: ModelSettingsView;
  apply: ApplyChange;
  openAdvanced: boolean;
}) {
  const { t } = useI18n();
  const entries = useMemo(() => configuredChatEntries(view), [view]);
  const childrenDiverge = llmChildrenDiverge(view);
  const [showAdd, setShowAdd] = useState(false);
  const [addedId, setAddedId] = useState<string | null>(null);
  const canAdd = canAddService(view, 'chat');
  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm leading-relaxed text-n-ink-2">{t('settings.page.models.subtitle')}</p>
      </div>

      <div className="space-y-3" aria-label={t('settings.page.models.roles.label')}>
        {ROLES.map((role) => (
          <RolePickerCard
            key={role.slot}
            view={view}
            apply={apply}
            role={role}
            showChildrenHint={role.slot === 'llm' && childrenDiverge}
          />
        ))}
      </div>

      <section aria-label={t('settings.page.models.providers.title')}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-n-ink">
              {t('settings.page.models.providers.title')}
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-n-ink-2">
              {t('settings.page.models.providers.subtitle')}
            </p>
          </div>
          {canAdd && (
            <Button size="sm" onClick={() => setShowAdd(true)} className="gap-1.5">
              <Plus className="size-3.5" />
              {t('settings.page.models.providers.addServer')}
            </Button>
          )}
        </div>
        {entries.length === 0 && (
          <p className="text-[13px] text-n-ink-2">
            {t('settings.page.models.providers.empty')}
          </p>
        )}
        <div className="space-y-3">
          {entries.map((entry) => (
            <ProviderAccordionCard
              key={entry.id}
              view={view}
              apply={apply}
              entry={entry}
              defaultOpen={entry.id === addedId}
            />
          ))}
        </div>
      </section>

      <AdvancedSlots view={view} apply={apply} initiallyOpen={openAdvanced} />

      <AddProviderDialog
        open={showAdd}
        onOpenChange={setShowAdd}
        view={view}
        apply={apply}
        onAdded={(id) => {
          setAddedId(id);
          setShowAdd(false);
        }}
      />
    </div>
  );
}
