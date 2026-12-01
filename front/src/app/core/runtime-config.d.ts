export {};

declare global {
  interface Window {
    turnstile?: {
      render(
        container: HTMLElement,
        options: {
          sitekey: string;
          callback: (token: string) => void;
          'expired-callback': () => void;
          'error-callback': () => void;
          theme?: 'light' | 'dark' | 'auto';
          appearance?: 'always' | 'execute' | 'interaction-only';
          execution?: 'render' | 'execute';
          retry?: 'auto' | 'never';
          'refresh-expired'?: 'auto' | 'manual' | 'never';
        },
      ): string;
      execute(widgetId?: string): void;
      reset(widgetId?: string): void;
      remove(widgetId: string): void;
    };
    SINGLESPLANS_CONFIG?: {
      turnstileSiteKey?: string;
      apiOrigin?: string;
    };
  }
}
