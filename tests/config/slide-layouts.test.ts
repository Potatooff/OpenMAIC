import { afterEach, describe, expect, it, vi } from 'vitest';
import { isSlideLayoutsEnabled, slideLayoutTheme } from '@/lib/config/slide-layouts';

describe('slide layout settings', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is off unless OPENMAIC_SLIDE_LAYOUTS is true or 1', () => {
    vi.stubEnv('OPENMAIC_SLIDE_LAYOUTS', '');
    expect(isSlideLayoutsEnabled()).toBe(false);
    vi.stubEnv('OPENMAIC_SLIDE_LAYOUTS', 'yes');
    expect(isSlideLayoutsEnabled()).toBe(false);
    vi.stubEnv('OPENMAIC_SLIDE_LAYOUTS', 'true');
    expect(isSlideLayoutsEnabled()).toBe(true);
    vi.stubEnv('OPENMAIC_SLIDE_LAYOUTS', '1');
    expect(isSlideLayoutsEnabled()).toBe(true);
  });

  it('uses the dark theme unless light is asked for', () => {
    vi.stubEnv('OPENMAIC_SLIDE_THEME', '');
    expect(slideLayoutTheme()).toBe('dark');
    vi.stubEnv('OPENMAIC_SLIDE_THEME', 'light');
    expect(slideLayoutTheme()).toBe('light');
  });

  it('takes any template by name, and dark for an unknown one', () => {
    vi.stubEnv('OPENMAIC_SLIDE_THEME', 'Notion');
    expect(slideLayoutTheme()).toBe('notion');
    vi.stubEnv('OPENMAIC_SLIDE_THEME', 'warm');
    expect(slideLayoutTheme()).toBe('warm');
    vi.stubEnv('OPENMAIC_SLIDE_THEME', 'neon');
    expect(slideLayoutTheme()).toBe('dark');
  });
});
