/**
 * Every model slot must have a human name and description in the source
 * locale; otherwise the Advanced slot list renders the raw slot id
 * (e.g. `agent.title`) instead of a translated title.
 */
import { describe, expect, it } from 'vitest';

import { MODEL_SLOTS } from '@/lib/config/model-slots';
import enUS from '@/lib/i18n/locales/en-US.json';

function slotKey(slot: string): string {
  return slot.replace(/\.(\w)/g, (_match, char: string) => char.toUpperCase());
}

describe('slot names', () => {
  it('has a name and description for every model slot', () => {
    const slots = enUS.settings.modelSettings.slots as Record<
      string,
      { name?: string; desc?: string }
    >;
    for (const slot of MODEL_SLOTS) {
      const entry = slots[slotKey(slot.id)];
      expect(entry?.name, `missing name for slot ${slot.id}`).toBeTruthy();
      expect(entry?.desc, `missing desc for slot ${slot.id}`).toBeTruthy();
    }
  });
});
