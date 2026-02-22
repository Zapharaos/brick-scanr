export class ThemeUtils {
  static get(): string {
    return localStorage.getItem('theme') || 'system';
  }

  static set(theme: string): void {
    localStorage.setItem('theme', theme);
  }

  static apply(theme: string): void {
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
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  }
}
