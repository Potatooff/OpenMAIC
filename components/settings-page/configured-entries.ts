/**
 * Which service entries a Settings page shows as tabs/cards, and which it
 * keeps behind a single Add affordance.
 *
 * Unlike Models (where Add a server is a dialog of its own), the Voice,
 * Documents and Web research panels *are* the add flow: an `available`
 * entry renders its key field, and saving it creates the provider. So
 * hiding every unconfigured entry would strand the user with no way to
 * add a key. Instead:
 *
 * - deployment/workspace entries are always shown — they exist;
 * - keyless `available` entries are shown too: they need no key, and
 *   their panels can be used or made the active service as-is (the
 *   browser's own speech, the built-in parsers, …);
 * - keyed `available` entries (the preset templates) are hidden behind
 *   one Add affordance per capability, which reveals them as a picker;
 *   selecting one renders its panel, so the add-key flow is unchanged;
 * - `server-only` entries are hidden: they only ever show a
 *   server-only notice, with nothing to change here.
 *
 * Filtering happens here, at the page level; `serviceEntries` itself is
 * shared with other surfaces and keeps its semantics.
 */
import type { SlotCapability } from '@/lib/config/model-slots';
import type { ModelSettingsView } from '@/lib/model-settings/client';
import { serviceEntries, type ServiceEntry } from '@/lib/model-settings/services';
import { registryIdsFor, registryInfoFor } from '@/components/settings/service-display';

export function isConfiguredTabEntry(
  entry: ServiceEntry,
  requiresApiKey: (registryId: string) => boolean,
): boolean {
  if (entry.state === 'deployment' || entry.state === 'workspace') return true;
  return entry.state === 'available' && !requiresApiKey(entry.registryId);
}

export function configuredEntries(
  view: ModelSettingsView,
  capability: SlotCapability,
): ServiceEntry[] {
  const requiresApiKey = registryInfoFor(view, capability).requiresApiKey;
  return serviceEntries(view, capability, registryIdsFor(view, capability)).filter((entry) =>
    isConfiguredTabEntry(entry, requiresApiKey),
  );
}

/** Keyed preset templates a user can add, kept behind the Add affordance. */
export function addableEntries(
  view: ModelSettingsView,
  capability: SlotCapability,
): ServiceEntry[] {
  const requiresApiKey = registryInfoFor(view, capability).requiresApiKey;
  return serviceEntries(view, capability, registryIdsFor(view, capability)).filter(
    (entry) => entry.state === 'available' && requiresApiKey(entry.registryId),
  );
}

/** Every entry a page may render a panel for: the shown tabs plus addable ones. */
export function panelEntries(
  view: ModelSettingsView,
  capability: SlotCapability,
): ServiceEntry[] {
  return [...configuredEntries(view, capability), ...addableEntries(view, capability)];
}
