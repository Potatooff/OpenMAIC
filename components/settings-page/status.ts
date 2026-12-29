/**
 * Pure status logic for the Settings pages: what a provider's status pill
 * says, and whether the `llm` bundle's children diverge from it.
 *
 * A pill means "configured", not "tested": it is derived from the entry's
 * state and whether the server can read a stored key (`entryConfigured`),
 * never from a Test result.
 */
import { findSlot, type ModelSettingsView, type SlotView } from '@/lib/model-settings/client';
import { entryConfigured, type ServiceEntry } from '@/lib/model-settings/services';

export type ProviderStatusKind =
  | 'setByServer'
  | 'connected'
  | 'needsKey'
  | 'notSetUp'
  | 'serverOnly'
  | 'needsAttention';

export const PROVIDER_STATUS_KEYS: Record<ProviderStatusKind, string> = {
  setByServer: 'settings.page.status.setByServer',
  connected: 'settings.page.status.connected',
  needsKey: 'settings.page.status.needsKey',
  notSetUp: 'settings.page.status.notSetUp',
  serverOnly: 'settings.page.status.serverOnly',
  needsAttention: 'settings.page.status.needsAttention',
};

export function providerStatus(entry: ServiceEntry, requiresApiKey = true): ProviderStatusKind {
  if (entry.state === 'deployment') return 'setByServer';
  if (entry.state === 'server-only') return 'serverOnly';
  if (entry.state === 'available') return 'notSetUp';
  // workspace
  if (entry.provider?.key?.unreadable) return 'needsAttention';
  return entryConfigured(entry, requiresApiKey) ? 'connected' : 'needsKey';
}

/** The effective model a slot resolves to, or null when it resolves to none. */
export function slotEffectiveRef(
  slot: SlotView | undefined,
): { providerId: string; modelId?: string } | null {
  const effective = slot?.effective;
  if (!effective || effective.status !== 'assigned') return null;
  return { providerId: effective.providerId, modelId: effective.modelId };
}

/** Whether the slot follows its parent (no assignment of its own). */
export function slotFollowsParent(slot: SlotView | undefined): boolean {
  return !!slot && slot.assignment === undefined;
}

/**
 * Whether any descendant of `llm` — other than the two roles that have
 * their own cards (`classroom`, `course.research`) and config-only slots —
 * has its own assignment, i.e. picking the Course writer bundle would not
 * move it. Picking `llm` never overwrites such children.
 */
export function llmChildrenDiverge(view: ModelSettingsView): boolean {
  const byId = new Map(view.slots.map((slot) => [slot.slot, slot]));
  return view.slots.some((slot) => {
    if (slot.slot === 'llm' || slot.slot === 'classroom' || slot.slot === 'course.research')
      return false;
    if (slot.configOnly) return false;
    if (slot.assignment === undefined) return false;
    let parent = slot.parent;
    while (parent) {
      if (parent === 'llm') return true;
      parent = byId.get(parent)?.parent ?? null;
    }
    return false;
  });
}

export function slotById(view: ModelSettingsView, slot: string): SlotView | undefined {
  return findSlot(view, slot);
}
