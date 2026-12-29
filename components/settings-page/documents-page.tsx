'use client';

/**
 * The Documents page: the document-parsing service (PDFSettings over the
 * `document` entries) plus a note that chapter recognition
 * (`material.chapters`) follows the Course writer unless Advanced gives
 * it its own model.
 */
import { useMemo, useState } from 'react';

import { useI18n } from '@/lib/hooks/use-i18n';
import { findSlot, type ApplyChange, type ModelSettingsView } from '@/lib/model-settings/client';
import { modelName, providerLabel } from '@/lib/model-settings/edit';
import { serviceEntries } from '@/lib/model-settings/services';
import { cn } from '@/lib/utils';
import { PDFSettings } from '@/components/settings/pdf-settings';
import { ServerSettingsGate } from '@/components/settings/server-settings';
import { entryName, registryIdsFor } from '@/components/settings/service-display';
import { slotEffectiveRef } from './status';

function DocumentsContent({ view, apply }: { view: ModelSettingsView; apply: ApplyChange }) {
  const { t } = useI18n();
  const entries = useMemo(
    () => serviceEntries(view, 'document', registryIdsFor(view, 'document')),
    [view],
  );
  const [selected, setSelected] = useState<string | undefined>(undefined);
  const entry =
    entries.find((item) => item.id === selected) ??
    entries.find(
      (item) =>
        item.provider &&
        (findSlot(view, 'document')?.effective as { providerId?: string }).providerId === item.id,
    ) ??
    entries[0];
  const chapters = findSlot(view, 'material.chapters');
  const chaptersRef = slotEffectiveRef(chapters);
  const chaptersValue = chaptersRef
    ? chaptersRef.modelId
      ? modelName(view, 'chat', chaptersRef.providerId, chaptersRef.modelId)
      : providerLabel(view, chaptersRef.providerId, t)
    : null;

  return (
    <div className="space-y-8">
      <p className="text-sm leading-relaxed text-n-ink-2">
        {t('settings.page.documents.subtitle')}
      </p>
      <section aria-label={t('settings.page.documents.title')}>
        <div className="flex flex-wrap gap-1" role="tablist">
          {entries.map((item) => (
            <button
              key={item.id}
              role="tab"
              aria-selected={entry?.id === item.id}
              data-testid={`settings-document-entry-${item.id}`}
              onClick={() => setSelected(item.id)}
              className={cn(
                'rounded-full px-3 py-1.5 text-[13px] transition-colors',
                entry?.id === item.id
                  ? 'bg-n-gray-bg font-medium text-n-ink'
                  : 'text-n-ink-2 hover:bg-n-hover hover:text-n-ink',
              )}
            >
              {entryName(item, 'document', t)}
            </button>
          ))}
        </div>
        {entry && (
          <div className="mt-4 rounded-lg border border-n-line p-4">
            <PDFSettings view={view} apply={apply} entry={entry} />
          </div>
        )}
      </section>
      <section
        className="rounded-lg border border-n-line p-4"
        data-testid="settings-documents-chapters-note"
      >
        <h2 className="text-sm font-semibold text-n-ink">
          {t('settings.page.documents.chaptersTitle')}
        </h2>
        <p className="mt-1 text-[13px] leading-relaxed text-n-ink-2">
          {t('settings.page.documents.chaptersNote')}
          {chaptersValue
            ? ` ${t('settings.page.documents.chaptersCurrent', { value: chaptersValue })}`
            : ''}
        </p>
      </section>
    </div>
  );
}

export function DocumentsPage() {
  return (
    <ServerSettingsGate>
      {(view, apply) => <DocumentsContent view={view} apply={apply} />}
    </ServerSettingsGate>
  );
}
