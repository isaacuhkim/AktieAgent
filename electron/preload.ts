import { contextBridge, ipcRenderer } from 'electron';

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

const api: TerminalBridgeApi = {
  isElectron: true,
  getAppVersion: () => ipcRenderer.invoke('app:version'),
  openExternal: (url: string) => ipcRenderer.invoke('app:openExternal', url),
  safeStorage: {
    isAvailable: () => ipcRenderer.invoke('secrets:isAvailable'),
    get: (key: string) => ipcRenderer.invoke('secrets:get', key),
    set: (key: string, value: string) => ipcRenderer.invoke('secrets:set', key, value),
  },
};

contextBridge.exposeInMainWorld('terminalApi', api);
