import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import en from '../src/i18n/en.json';
import es from '../src/i18n/es.json';
import fr from '../src/i18n/fr.json';
import { I18nProvider, cycleLanguage } from '../src/i18n';
import { ThemeProvider } from '../src/theme';
import { AppShell } from '../src/components/layout/AppShell';
import { formatTrackGroupLabel } from '../src/services/lyrics';
import { formatCountryName } from '../src/services/worldCountries';

function flattenKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...flattenKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

describe('Trilingual i18n support (EN / ES / FR)', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('hmc_language', 'en');
  });

  afterEach(() => {
    cleanup();
  });

  it('maintains 100% key parity across en.json, es.json, and fr.json with non-empty values', () => {
    const enKeys = flattenKeys(en);
    const esKeys = flattenKeys(es);
    const frKeys = flattenKeys(fr);

    expect(esKeys).toEqual(enKeys);
    expect(frKeys).toEqual(enKeys);

    // Ensure no empty strings in fr.json
    const walkCheck = (obj: Record<string, unknown>) => {
      for (const v of Object.values(obj)) {
        if (v && typeof v === 'object') walkCheck(v as Record<string, unknown>);
        else expect(String(v).trim().length).toBeGreaterThan(0);
      }
    };
    walkCheck(fr);
  });

  it('cycles EN -> ES -> FR -> EN via header language button and renders French UI', () => {
    expect(cycleLanguage('en')).toBe('es');
    expect(cycleLanguage('es')).toBe('fr');
    expect(cycleLanguage('fr')).toBe('en');

    render(
      <ThemeProvider>
        <I18nProvider>
          <AppShell
            activeTab="collection"
            onSelectTab={vi.fn()}
            syncStatus="not_connected"
            onSyncTap={vi.fn()}
            isOnline
            toastMessage={null}
          >
            <div>Body</div>
          </AppShell>
        </I18nProvider>
      </ThemeProvider>,
    );

    const langBtn = screen.getByRole('button', { name: 'Toggle language' });
    expect(langBtn.textContent).toBe('EN');

    fireEvent.click(langBtn);
    expect(langBtn.textContent).toBe('ES');

    fireEvent.click(langBtn);
    expect(langBtn.textContent).toBe('FR');
    expect(localStorage.getItem('hmc_language')).toBe('fr');
    expect(screen.getByText('Réglages')).toBeTruthy();
    expect(screen.getByText('Scanner')).toBeTruthy();
  });

  it('formats French vinyl sides (Face A / Face B / Face 1–4), CD discs (Disque 1), and country names', () => {
    expect(
      formatTrackGroupLabel(1, { format: 'vinyl', totalGroups: 2, explicitLabel: 'Side A', lang: 'fr' }),
    ).toBe('Face A');
    expect(
      formatTrackGroupLabel(2, { format: 'vinyl', totalGroups: 2, explicitLabel: 'Side B', lang: 'fr' }),
    ).toBe('Face B');
    expect(
      formatTrackGroupLabel(3, { format: 'vinyl', totalGroups: 4, subFormat: '2xLP', lang: 'fr' }),
    ).toBe('Face 3');
    expect(
      formatTrackGroupLabel(2, { format: 'cd', totalGroups: 2, lang: 'fr' }),
    ).toBe('Disque 2');
    expect(formatCountryName('GB', 'fr')).toBeTruthy();
  });
});
