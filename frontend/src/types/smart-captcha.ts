export interface SmartCaptchaRenderParams {
  sitekey: string;
  callback?: (token: string) => void;
  'expired-callback'?: () => void;
  'error-callback'?: () => void;
  hl?: string;
  theme?: 'light' | 'dark' | 'auto';
  invisible?: boolean;
}

export interface SmartCaptchaApi {
  render: (container: HTMLElement | string, params: SmartCaptchaRenderParams) => number;
  reset: (widgetId?: number) => void;
  getResponse?: (widgetId?: number) => string;
  execute?: (widgetId?: number) => void;
  destroy?: (widgetId: number) => void;
}

declare global {
  interface Window {
    smartCaptcha?: SmartCaptchaApi;
    onSmartCaptchaReady?: () => void;
  }
}
