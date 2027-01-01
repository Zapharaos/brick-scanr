export class ThemeUtils {
  /** Guards against SSR / prerender where browser globals are absent. */
  private static get hasWindow(): boolean {
    return typeof window !== 'undefined' && typeof document !== 'undefined';
  }

  static get(): string {
    if (typeof localStorage === 'undefined') return 'system';
    return localStorage.getItem('theme') || 'system';
  }

  static set(theme: string): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem('theme', theme);
  }

  static apply(theme: string): void {
    if (!this.hasWindow) return;
    if (theme === 'system') {
      // Check system preference
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      if (prefersDark) {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    } else if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }

  static loadAndApply(): void {
    const theme = this.get();
    this.apply(theme);
    if (this.hasWindow) {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.apply(this.get()));
    }
  }

  static setAndApply(theme: string): void {
    this.set(theme);
    this.apply(theme);
  }

  static isDark(): boolean {
    const theme = this.get();
    if (theme === 'dark') {
      return true;
    } else if (theme === 'system') {
      return this.hasWindow && window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  }
}
