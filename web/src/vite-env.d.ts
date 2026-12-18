export interface TerminalBridgeApi {
  readonly isElectron: true;
  getAppVersion: () => Promise<string>;
  openExternal: (url: string) => Promise<void>;
  safeStorage: {
    isAvailable: () => Promise<boolean>;
    get: (key: string) => Promise<string | null>;
    set: (key: string, value: string) => Promise<boolean>;
  };
}

declare global {
  interface Window {
    terminalApi?: TerminalBridgeApi;
  }
}
