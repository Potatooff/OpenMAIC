'use client';

/**
 * The Advanced slot list on the Models page: every slot, pipeline-grouped,
 * edited through the existing SlotPicker (fallback and thinking controls
 * appear there only when a slot has its own model). Locked slots are
 * read-only. The old pan/zoom model map stays available as an optional
 * toggle inside Advanced.
 */
import { useState } from 'react';
import { ChevronDown, Lock } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/hooks/use-i18n';
import { findSlot, type ApplyChange, type ModelSettingsView } from '@/lib/model-settings/client';
import { modelName, providerLabel } from '@/lib/model-settings/edit';
import { slotEditable } from '@/lib/model-settings/shape';
import { cn } from '@/lib/utils';
import { CourseModelMap } from '@/components/settings/models';
import { SlotPicker } from '@/components/settings/models/slot-picker';
import { slotDescription, slotName } from '@/components/settings/models/slot-meta';
import { slotEffectiveRef, slotFollowsParent } from './status';

export const SLOT_GROUPS: readonly { key: string; slots: readonly string[] }[] = [
  {
    key: 'writing',
    slots: [
      'llm',
      'course.outline',
      'course.agents',
      'course.content',
      'course.content.slide',
      'course.content.quiz',
      'course.content.interactive',
      'course.content.pbl',
      'course.actions',
    ],
  },
  { key: 'classroomAgent', slots: ['classroom', 'agent', 'agent.title'] },
  {
    key: 'researchDocuments',
    slots: ['course.research', 'material.chapters', 'webSearch', 'webFetch', 'document'],
  },
  { key: 'voice', slots: ['tts', 'asr'] },
];

export function AdvancedSlots({
  view,
  apply,
  initiallyOpen,
}: {
  view: ModelSettingsView;
  apply: ApplyChange;
  initiallyOpen?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(!!initiallyOpen);
  const [showMap, setShowMap] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <section id="settings-advanced" className="rounded-lg border border-n-line bg-background">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-3 p-4 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-n-ink">
            {t('settings.page.models.advanced.title')}
          </span>
          <span className="block text-[13px] text-n-ink-2">
            {t('settings.page.models.advanced.desc')}
          </span>
        </span>
        <ChevronDown
          className={cn('size-4 shrink-0 text-n-ink-2 transition-transform', open && 'rotate-180')}
        />
      </button>

      {open && (
        <div className="space-y-6 border-t border-n-line p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] text-n-ink-2">{t('settings.page.models.advanced.hint')}</p>
            <Button variant="outline" size="sm" onClick={() => setShowMap((value) => !value)}>
              {t(
                showMap
                  ? 'settings.page.models.advanced.hideMap'
                  : 'settings.page.models.advanced.showMap',
              )}
            </Button>
          </div>

          {showMap && (
            <div className="min-h-[420px] rounded-lg border border-n-line p-3">
              <CourseModelMap view={view} apply={apply} onManageProviders={() => undefined} />
            </div>
          )}

          {SLOT_GROUPS.map((group) => (
            <div key={group.key}>
              <h3 className="mb-2 text-[13px] font-semibold text-n-ink-2">
                {t(`settings.page.models.advanced.groups.${group.key}`)}
              </h3>
              <ul className="divide-y divide-n-line rounded-lg border border-n-line">
                {group.slots.map((slotId) => {
                  const slot = findSlot(view, slotId);
                  if (!slot) return null;
                  const effective = slotEffectiveRef(slot);
                  const value = effective
                    ? effective.modelId
                      ? modelName(view, slot.capability, effective.providerId, effective.modelId)
                      : providerLabel(view, effective.providerId, t)
                    : null;
                  const editable = slotEditable(slot);
                  const isEditing = editing === slotId;
                  return (
                    <li key={slotId} data-testid={`settings-advanced-slot-${slotId}`}>
                      <div className="flex flex-wrap items-center justify-between gap-3 p-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-n-ink">{slotName(t, slotId)}</p>
                          <p className="text-[13px] text-n-ink-2">
                            {slotDescription(t, slotId) ?? ''}
                            {value
                              ? ` · ${value}`
                              : slotFollowsParent(slot) && slot.parent
                                ? ` · ${t('settings.modelSettings.source.inherited', { name: slotName(t, slot.parent) })}`
                                : ` · ${t('settings.modelSettings.card.unassigned')}`}
                          </p>
                          {slot.configOnly && (
                            <p className="text-[13px] text-n-ink-2">
                              {t('settings.page.models.advanced.configOnly')}
                            </p>
                          )}
                        </div>
                        {editable ? (
                          <Button
                            variant="outline"
                            size="sm"
                            aria-expanded={isEditing}
                            onClick={() => setEditing(isEditing ? null : slotId)}
                          >
                            {t('settings.page.models.roles.change')}
                          </Button>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-[13px] text-n-ink-2">
                            <Lock className="size-3.5" aria-hidden="true" />
                            {t('settings.modelSettings.card.lockedHint')}
                          </span>
                        )}
                      </div>
                      {isEditing && editable && (
                        <div className="border-t border-n-line p-2">
                          <SlotPicker
                            view={view}
                            slot={slot}
                            apply={apply}
                            onDone={() => setEditing(null)}
                            t={t}
                          />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
