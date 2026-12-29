import { describe, expect, it } from 'vitest';

import {
  legacySectionToPage,
  resolveSettingsSection,
  visibleSettingsSections,
} from '@/components/settings-page/sections';
import { chatPreset, makeView, withLlm, workspaceProvider } from '../model-settings/fixtures';

describe('resolveSettingsSection', () => {
  it('passes current sections through', () => {
    expect(resolveSettingsSection('voice')).toEqual({ section: 'voice', advanced: false });
    expect(resolveSettingsSection('appearance')).toEqual({
      section: 'appearance',
      advanced: false,
    });
    expect(resolveSettingsSection('models', '1')).toEqual({ section: 'models', advanced: true });
  });

  it('maps legacy deep links', () => {
    expect(resolveSettingsSection('providers')).toEqual({ section: 'models', advanced: false });
    expect(resolveSettingsSection('model-services')).toEqual({
      section: 'models',
      advanced: false,
    });
    expect(resolveSettingsSection('course-models')).toEqual({ section: 'models', advanced: true });
    expect(resolveSettingsSection('tts')).toEqual({ section: 'voice', advanced: false });
    expect(resolveSettingsSection('asr')).toEqual({ section: 'voice', advanced: false });
    expect(resolveSettingsSection('pdf')).toEqual({ section: 'documents', advanced: false });
    expect(resolveSettingsSection('web-fetch')).toEqual({
      section: 'web-research',
      advanced: false,
    });
    expect(resolveSettingsSection('web-search')).toEqual({
      section: 'web-research',
      advanced: false,
    });
    expect(resolveSettingsSection('general')).toEqual({ section: 'appearance', advanced: false });
  });

  it('falls back to models for unknown or missing values', () => {
    expect(resolveSettingsSection(undefined)).toEqual({ section: 'models', advanced: false });
    expect(resolveSettingsSection('nope')).toEqual({ section: 'models', advanced: false });
  });

  it('maps a legacy SettingsSection through legacySectionToPage', () => {
    expect(legacySectionToPage('course-models')).toEqual({ section: 'models', advanced: true });
    expect(legacySectionToPage(undefined)).toEqual({ section: 'models', advanced: false });
  });
});

describe('visibleSettingsSections', () => {
  const yourself = withLlm(
    makeView({ presets: [chatPreset], providers: [workspaceProvider('acme')] }),
  );

  it('lists capability pages and appearance when users may set things up', () => {
    expect(
      visibleSettingsSections(yourself, { skillsAvailable: true, sandboxAvailable: true }),
    ).toEqual(['models', 'voice', 'documents', 'web-research', 'skills', 'sandbox', 'appearance']);
  });

  it('gates skills and sandbox on their probes', () => {
    const sections = visibleSettingsSections(yourself, {
      skillsAvailable: false,
      sandboxAvailable: false,
    });
    expect(sections).not.toContain('skills');
    expect(sections).not.toContain('sandbox');
    expect(sections).toContain('models');
  });

  it('keeps capability pages in the choose shape (no user keys)', () => {
    const choose = makeView({ allowUserKeys: false, presets: [], providers: [] });
    const sections = visibleSettingsSections(choose, {
      skillsAvailable: false,
      sandboxAvailable: false,
    });
    expect(sections).toEqual(['models', 'voice', 'documents', 'web-research', 'appearance']);
  });

  it('hides capability pages in the admin shape, keeping models and appearance', () => {
    const admin = makeView({
      slots: makeView().slots.map((slot) => ({ ...slot, locked: true })),
    });
    expect(
      visibleSettingsSections(admin, { skillsAvailable: true, sandboxAvailable: true }),
    ).toEqual(['models', 'skills', 'sandbox', 'appearance']);
  });

  it('lists everything except probed sections while the view loads', () => {
    expect(
      visibleSettingsSections(null, { skillsAvailable: false, sandboxAvailable: false }),
    ).toEqual(['models', 'voice', 'documents', 'web-research', 'appearance']);
  });
});
