import { Injectable, signal } from '@angular/core';

export type ThemePreference = 'dark' | 'light' | 'system';

const STORAGE_KEY = 'kyro-theme';

@Injectable({
  providedIn: 'root',
})
export class ThemeService {
  public readonly preference = signal<ThemePreference>('dark');
  public readonly resolvedTheme = signal<'dark' | 'light'>('dark');

  private mediaQuery: MediaQueryList | null = null;

  constructor() {
    this.init();
  }

  public init() {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    const stored = window.localStorage.getItem(STORAGE_KEY) as ThemePreference | null;
    const initial: ThemePreference =
      stored === 'dark' || stored === 'light' || stored === 'system'
        ? stored
        : 'dark';

    this.preference.set(initial);

    if (typeof window.matchMedia === 'function') {
      this.mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      this.mediaQuery.addEventListener('change', () => {
        if (this.preference() === 'system') {
          this.applyTheme('system');
        }
      });
    }

    this.applyTheme(initial);
  }

  public setTheme(pref: ThemePreference) {
    this.preference.set(pref);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, pref);
    }
    this.applyTheme(pref);
  }

  private applyTheme(pref: ThemePreference) {
    if (typeof document === 'undefined') return;

    const systemPrefersDark = this.mediaQuery ? this.mediaQuery.matches : true;
    const effective: 'dark' | 'light' =
      pref === 'system' ? (systemPrefersDark ? 'dark' : 'light') : pref;

    this.resolvedTheme.set(effective);

    const html = document.documentElement;
    html.classList.remove('dark', 'light');
    html.classList.add(effective);
    html.setAttribute('data-theme', effective);
  }
}
