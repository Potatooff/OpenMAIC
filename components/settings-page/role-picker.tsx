'use client';

/**
 * A role card on the Models page: one human-named job (Course writer,
 * Classroom voice, Quick helper) backed by one slot. Picking a model
 * writes only that slot (`modelChange` keeps its fallback); picking
 * "Same as course writer" clears the slot so it follows `llm` again.
 * Picking the `llm` bundle never touches child slots with their own
 * assignment — the card says so when children diverge.
 */
import { useState } from 'react';
import { ChevronDown, Lock, Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/lib/hooks/use-i18n';
import { findSlot, type ApplyChange, type ModelSettingsView } from '@/lib/model-settings/client';
import {
  modelChange,
  modelName,
  modelRef,
  providerLabel,
  providersFor,
  slotChange,
} from '@/lib/model-settings/edit';
import { slotEditable } from '@/lib/model-settings/shape';
import { cn } from '@/lib/utils';
import { slotEffectiveRef, slotFollowsParent } from './status';

export interface RoleDefinition {
  slot: string;
  titleKey: string;
  descKey: string;
  /** Non-root roles follow `llm` ("Same as course writer") instead of a model. */
  followable?: boolean;
}

export const ROLES: readonly RoleDefinition[] = [
  {
    slot: 'llm',
    titleKey: 'settings.page.models.roles.courseWriter.title',
    descKey: 'settings.page.models.roles.courseWriter.desc',
  },
  {
    slot: 'classroom',
    titleKey: 'settings.page.models.roles.classroomVoice.title',
    descKey: 'settings.page.models.roles.classroomVoice.desc',
    followable: true,
  },
  {
    slot: 'course.research',
    titleKey: 'settings.page.models.roles.quickHelper.title',
    descKey: 'settings.page.models.roles.quickHelper.desc',
    followable: true,
  },
];

export function RolePickerCard({
  view,
  apply,
  role,
  showChildrenHint,
}: {
  view: ModelSettingsView;
  apply: ApplyChange;
  role: RoleDefinition;
  showChildrenHint?: boolean;
}) {
  const { t } = useI18n();
  const slot = findSlot(view, role.slot);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  if (!slot) return null;
  const editable = slotEditable(slot);
  const effective = slotEffectiveRef(slot);
  const currentLabel = effective
    ? effective.modelId
      ? modelName(view, 'chat', effective.providerId, effective.modelId)
      : providerLabel(view, effective.providerId, t)
    : null;
  const follows = slotFollowsParent(slot);
  const providers = providersFor(view, 'chat');

  const run = async (key: string, change: ReturnType<typeof modelChange>) => {
    setBusy(key);
    setError(null);
    const result = await apply(change, view);
    if (result.ok) setOpen(false);
    else setError(result.message);
    setBusy(null);
  };

  const pickModel = (ref: string) => {
    if (effective && modelRef(effective.providerId, effective.modelId) === ref && !follows) {
      setOpen(false);
      return;
    }
    void run(ref, modelChange(slot, ref));
  };

  return (
    <section
      data-testid={`settings-role-${role.slot}`}
      className="rounded-lg border border-n-line bg-background"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 p-4">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-n-ink">{t(role.titleKey)}</h3>
          <p className="mt-1 text-[13px] leading-relaxed text-n-ink-2">{t(role.descKey)}</p>
          <p className="mt-2 text-sm text-n-ink">
            {currentLabel ? (
              <>
                <span className="text-n-ink-2">{t('settings.page.models.roles.current')}</span>{' '}
                {currentLabel}
              </>
            ) : (
              <span className="text-n-ink-2">{t('settings.page.models.roles.notSet')}</span>
            )}
            {follows && role.followable && (
              <span className="text-n-ink-2">
                {' '}
                · {t('settings.page.models.roles.sameAsWriter')}
              </span>
            )}
          </p>
          {showChildrenHint && (
            <p className="mt-1 text-[13px] text-n-ink-2">
              {t('settings.page.models.roles.childrenHint')}
            </p>
          )}
        </div>
        {editable ? (
          <Button
            variant="outline"
            size="sm"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
            className="shrink-0"
          >
            {t('settings.page.models.roles.change')}
            <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
          </Button>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[13px] text-n-ink-2">
            <Lock className="size-3.5" aria-hidden="true" />
            {t('settings.modelSettings.card.lockedHint')}
          </span>
        )}
      </div>

      {open && editable && (
        <div className="border-t border-n-line p-2" role="group" aria-label={t(role.titleKey)}>
          {role.followable && (
            <button
              type="button"
              disabled={!!busy}
              onClick={() => void run('follow', slotChange(slot, { kind: 'follow' }))}
              className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-n-hover disabled:opacity-50"
            >
              {t('settings.page.models.roles.sameAsWriter')}
              {follows && (
                <span className="ml-auto size-1.5 rounded-full bg-n-ink" aria-hidden="true" />
              )}
              {busy === 'follow' && <Loader2 className="ml-auto size-3.5 animate-spin" />}
            </button>
          )}
          {providers.length === 0 && (
            <p className="px-2 py-2 text-[13px] text-n-ink-2">
              {t('settings.modelSettings.picker.noProviders')}
            </p>
          )}
          {providers.map((provider) => {
            const models = provider.capabilities.chat?.models ?? [];
            return (
              <div key={provider.id}>
                <p className="px-2 pb-0.5 pt-2 text-[13px] text-n-ink-2">
                  {providerLabel(view, provider.id, t)}
                </p>
                {models.map((model) => {
                  const ref = modelRef(provider.id, model.id);
                  const current =
                    effective && modelRef(effective.providerId, effective.modelId) === ref;
                  return (
                    <button
                      key={model.id}
                      type="button"
                      disabled={!!busy}
                      onClick={() => pickModel(ref)}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-n-hover disabled:opacity-50"
                    >
                      {model.name}
                      {current && (
                        <span
                          className="ml-auto size-1.5 rounded-full bg-n-ink"
                          aria-hidden="true"
                        />
                      )}
                      {busy === ref && <Loader2 className="ml-auto size-3.5 animate-spin" />}
                    </button>
                  );
                })}
                {models.length === 0 && (
                  <form
                    className="flex items-center gap-2 px-2 py-1"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const value = typed[provider.id]?.trim();
                      if (value) pickModel(modelRef(provider.id, value));
                    }}
                  >
                    <Input
                      value={typed[provider.id] ?? ''}
                      onChange={(event) =>
                        setTyped((prev) => ({ ...prev, [provider.id]: event.target.value }))
                      }
                      placeholder={t('settings.modelSettings.picker.modelId')}
                      aria-label={t('settings.modelSettings.picker.modelId')}
                      className="h-8 font-mono text-sm"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      disabled={!!busy || !typed[provider.id]?.trim()}
                    >
                      {t('settings.modelSettings.picker.use')}
                    </Button>
                  </form>
                )}
              </div>
            );
          })}
          {error && (
            <p
              role="alert"
              className="mx-2 mb-2 mt-1 rounded-md bg-n-red-bg px-2.5 py-2 text-[13px] text-n-red"
            >
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
