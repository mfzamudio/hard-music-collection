import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../src/i18n';
import {
  THEME_STORAGE_KEY,
  ThemeProvider,
  cycleThemeMode,
  resolveThemeMode,
} from '../src/theme';
import { AppShell } from '../src/components/layout/AppShell';
import { AboutPage } from '../src/pages/AboutPage';
import {
  APP_VERSION,
  FEEDBACK_EMAIL,
  GITHUB_ISSUES_URL,
  GITHUB_REPO_URL,
  PUBLISHER_NAME,
  WEBSITE_URL,
} from '../src/appMeta';

describe('v1.10 navigation drawer, theme switcher, and About page', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('hmc_language', 'en');
    document.documentElement.className = '';
  });

  afterEach(() => {
    cleanup();
  });

  it('resolves and cycles dark, light (daily), and system theme modes', () => {
    expect(resolveThemeMode('dark', false)).toBe('dark');
    expect(resolveThemeMode('light', true)).toBe('light');
    expect(resolveThemeMode('system', true)).toBe('dark');
    expect(resolveThemeMode('system', false)).toBe('light');

    expect(cycleThemeMode('dark')).toBe('light');
    expect(cycleThemeMode('light')).toBe('system');
    expect(cycleThemeMode('system')).toBe('dark');
  });

  it('opens top-left hamburger drawer, navigates to About, keeps 5 bottom tabs, and cycles header theme button', () => {
    const onSelectTab = vi.fn();

    render(
      <ThemeProvider>
        <I18nProvider>
          <AppShell
            activeTab="collection"
            onSelectTab={onSelectTab}
            syncStatus="not_connected"
            onSyncTap={vi.fn()}
            isOnline
            toastMessage={null}
          >
            <div>Main Body</div>
          </AppShell>
        </I18nProvider>
      </ThemeProvider>,
    );

    // Bottom navigation keeps all 5 core tabs
    const navButtons = document.querySelectorAll('nav.fixed button');
    expect(navButtons.length).toBe(5);

    // Theme button next to language cycles dark -> light -> system
    const themeBtn = screen.getByRole('button', { name: /Switch appearance theme/i });
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    fireEvent.click(themeBtn);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(document.documentElement.classList.contains('light')).toBe(true);

    fireEvent.click(themeBtn);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('system');

    // Open top-left hamburger navigation drawer
    const menuBtn = screen.getByRole('button', { name: /Open navigation menu/i });
    fireEvent.click(menuBtn);

    const dialog = screen.getByRole('dialog', { name: /Navigation menu/i });
    expect(dialog).toBeTruthy();

    const aboutBtn = screen.getByRole('button', { name: /About & Feedback/i });
    fireEvent.click(aboutBtn);

    expect(onSelectTab).toHaveBeenCalledWith('about');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('renders AboutPage with publisher info, version, website, GitHub, and feedback links', () => {
    render(
      <ThemeProvider>
        <I18nProvider>
          <AboutPage />
        </I18nProvider>
      </ThemeProvider>,
    );

    expect(screen.getByText(PUBLISHER_NAME)).toBeTruthy();
    expect(screen.getByText(`v${APP_VERSION}`)).toBeTruthy();
    expect(screen.getByText(FEEDBACK_EMAIL)).toBeTruthy();

    const websiteLink = screen.getByRole('link', { name: /Website/i });
    expect(websiteLink.getAttribute('href')).toBe(WEBSITE_URL);

    const repoLink = screen.getByRole('link', { name: /GitHub Repo/i });
    expect(repoLink.getAttribute('href')).toBe(GITHUB_REPO_URL);

    const issuesLink = screen.getByRole('link', { name: /Open GitHub Issue/i });
    expect(issuesLink.getAttribute('href')).toBe(GITHUB_ISSUES_URL);

    const emailLink = screen.getByRole('link', { name: /Send Email/i });
    expect(emailLink.getAttribute('href')).toContain(`mailto:${FEEDBACK_EMAIL}`);
  });
});
