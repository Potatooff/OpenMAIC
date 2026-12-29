'use client';

/**
 * The full-page Settings shell: a left sidebar (Home, then the gated
 * Settings sections) and one section at a time from `?section=`. Legacy
 * deep links map onto the new sections. The heading is the page's one
 * `<h1>` and receives focus when the section changes.
 */
import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Boxes,
  FileText,
  Home,
  Search,
  Settings,
  Sparkles,
  Volume2,
  type LucideIcon,
} from 'lucide-react';

import { useI18n } from '@/lib/hooks/use-i18n';
import { useAgentRuntimeAvailable } from '@/lib/hooks/use-agent-runtime-available';
import { useModelSettingsView } from '@/lib/model-settings/use-model-settings';
import { readSandboxSettings } from '@/components/sandbox/client';
import { cn } from '@/lib/utils';
import { useState } from 'react';
import { AppearancePage } from './appearance-page';
import { DocumentsPage } from './documents-page';
import { ModelsPage } from './models-page';
import { resolveSettingsSection, visibleSettingsSections } from './sections';
import { SkillSettings } from '@/components/settings/skill-settings';
import { SandboxSettings } from '@/components/settings/sandbox-settings';
import { VoicePage } from './voice-page';
import { WebResearchPage } from './web-research-page';
import type { SettingsPageSection } from '@/lib/types/settings';

const NAV: { id: SettingsPageSection; icon: LucideIcon; labelKey: string }[] = [
  { id: 'models', icon: Boxes, labelKey: 'settings.page.nav.models' },
  { id: 'voice', icon: Volume2, labelKey: 'settings.page.nav.voice' },
  { id: 'documents', icon: FileText, labelKey: 'settings.page.nav.documents' },
  { id: 'web-research', icon: Search, labelKey: 'settings.page.nav.webResearch' },
  { id: 'skills', icon: Sparkles, labelKey: 'settings.page.nav.skills' },
  { id: 'sandbox', icon: Boxes, labelKey: 'settings.page.nav.sandbox' },
  { id: 'appearance', icon: Settings, labelKey: 'settings.page.nav.appearance' },
];

const HEADINGS: Record<SettingsPageSection, string> = {
  models: 'settings.page.nav.models',
  voice: 'settings.page.nav.voice',
  documents: 'settings.page.nav.documents',
  'web-research': 'settings.page.nav.webResearch',
  skills: 'settings.skills.title',
  sandbox: 'sandbox.settings.title',
  appearance: 'settings.page.nav.appearance',
};

export function SettingsShell() {
  const { t } = useI18n();
  const router = useRouter();
  const searchParams = useSearchParams();
  const headingRef = useRef<HTMLHeadingElement>(null);

  const skillsAvailable = useAgentRuntimeAvailable();
  const [sandboxAvailable, setSandboxAvailable] = useState(false);
  useEffect(() => {
    let current = true;
    readSandboxSettings().then(
      () => {
        if (current) setSandboxAvailable(true);
      },
      () => {
        if (current) setSandboxAvailable(false);
      },
    );
    return () => {
      current = false;
    };
  }, []);

  const modelView = useModelSettingsView();
  const visible = useMemo(
    () => visibleSettingsSections(modelView, { skillsAvailable, sandboxAvailable }),
    [modelView, skillsAvailable, sandboxAvailable],
  );
  const resolved = resolveSettingsSection(
    searchParams.get('section'),
    searchParams.get('advanced'),
  );
  const section = visible.includes(resolved.section) ? resolved.section : (visible[0] ?? 'models');

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: false });
  }, [section]);

  const navigate = (id: SettingsPageSection) => {
    router.push(`/settings?section=${id}`);
  };

  return (
    <div className="flex min-h-[100dvh] flex-col sm:flex-row">
      <nav
        aria-label={t('settings.title')}
        className="border-b border-n-line bg-n-side p-2 sm:w-60 sm:shrink-0 sm:border-b-0 sm:border-r sm:py-4"
      >
        <button
          type="button"
          data-testid="settings-nav-home"
          onClick={() => router.push('/')}
          className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm text-n-ink-2 transition-colors hover:bg-n-hover hover:text-n-ink sm:mb-4"
        >
          <Home className="size-4 shrink-0" aria-hidden="true" />
          {t('settings.page.nav.home')}
        </button>
        <p className="hidden px-2 pb-1 text-[13px] font-medium text-n-ink-2 sm:block">
          {t('settings.title')}
        </p>
        <div className="flex gap-1 overflow-x-auto sm:flex-col sm:space-y-0.5 sm:overflow-visible">
          {NAV.filter(({ id }) => visible.includes(id)).map(({ id, icon: Icon, labelKey }) => (
            <button
              key={id}
              type="button"
              data-testid={`settings-nav-${id}`}
              aria-current={section === id ? 'page' : undefined}
              onClick={() => navigate(id)}
              className={cn(
                'flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-md px-2 py-1.5 text-left text-sm transition-colors sm:w-full sm:whitespace-normal',
                section === id
                  ? 'bg-n-hover font-medium text-n-ink'
                  : 'text-n-ink-2 hover:bg-n-hover hover:text-n-ink',
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{t(labelKey)}</span>
            </button>
          ))}
        </div>
      </nav>

      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="mb-6 text-2xl font-semibold text-n-ink outline-none"
          >
            {t(HEADINGS[section])}
          </h1>
          {section === 'models' && <ModelsPage openAdvanced={resolved.advanced} />}
          {section === 'voice' && <VoicePage />}
          {section === 'documents' && <DocumentsPage />}
          {section === 'web-research' && <WebResearchPage />}
          {section === 'skills' && <SkillSettings />}
          {section === 'sandbox' && <SandboxSettings />}
          {section === 'appearance' && <AppearancePage />}
        </div>
      </main>
    </div>
  );
}

export function SettingsPageWithSuspense() {
  return (
    <Suspense>
      <SettingsShell />
    </Suspense>
  );
}
