import { useCallback, useEffect, useState } from 'react';
import type { DashboardId, HealthResponse, SettingsResponse } from '@core/types/index';
import { api } from './lib/api';
import { CommandBar } from './components/CommandBar';
import { StatusBar } from './components/StatusBar';
import { SettingsView } from './components/SettingsView';
import { MarketDashboard } from './dashboards/MarketDashboard';
import { EconomicDashboard } from './dashboards/EconomicDashboard';
import { PortfolioDashboard } from './dashboards/PortfolioDashboard';
import { NewsDashboard } from './dashboards/NewsDashboard';
import { GeopoliticsDashboard } from './dashboards/GeopoliticsDashboard';
import { DailyBriefDashboard } from './dashboards/DailyBriefDashboard';

export default function App() {
  const [active, setActive] = useState<DashboardId>('DAILY');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [online, setOnline] = useState(true);
  const [settings, setSettings] = useState<SettingsResponse | null>(null);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [lastGlobalRefresh, setLastGlobalRefresh] = useState<string | null>(null);

  const loadMeta = useCallback(async () => {
    try {
      const [h, s] = await Promise.all([api.getHealth(), api.getSettings()]);
      setHealth(h);
      setSettings(s);
      setOnline(true);
    } catch {
      setOnline(false);
    }
  }, []);

  useEffect(() => {
    void loadMeta();
    if (window.terminalApi?.isElectron) {
      window.terminalApi
        .getAppVersion()
        .then((v) => setAppVersion(v))
        .catch(() => undefined);
    }
    const id = window.setInterval(() => {
      void loadMeta();
    }, 30000);
    return () => window.clearInterval(id);
  }, [loadMeta]);

  const handleRefreshAll = useCallback(async () => {
    setRefreshingAll(true);
    try {
      await api.clearCache();
      setRefreshToken((n) => n + 1);
      setLastGlobalRefresh(new Date().toISOString());
      await loadMeta();
    } catch {
      setOnline(false);
    } finally {
      setRefreshingAll(false);
    }
  }, [loadMeta]);

  useEffect(() => {
    const secs = settings?.autoRefreshSeconds ?? 0;
    if (secs <= 0) return;
    const id = window.setInterval(() => {
      setRefreshToken((n) => n + 1);
      setLastGlobalRefresh(new Date().toISOString());
    }, secs * 1000);
    return () => window.clearInterval(id);
  }, [settings?.autoRefreshSeconds]);

  return (
    <div className="terminal-shell">
      <CommandBar
        active={active}
        onSelect={setActive}
        onRefreshAll={() => void handleRefreshAll()}
        refreshingAll={refreshingAll}
        isDemoPortfolio={Boolean(health?.isDemoPortfolio)}
      />

      <main className="workspace">
        {active === 'MKT' && <MarketDashboard refreshToken={refreshToken} />}
        {active === 'ECO' && <EconomicDashboard refreshToken={refreshToken} />}
        {active === 'PORT' && (
          <PortfolioDashboard
            refreshToken={refreshToken}
            onPortfolioChanged={() => void loadMeta()}
          />
        )}
        {active === 'NEWS' && <NewsDashboard refreshToken={refreshToken} />}
        {active === 'GEO' && <GeopoliticsDashboard refreshToken={refreshToken} />}
        {active === 'DAILY' && (
          <DailyBriefDashboard refreshToken={refreshToken} onNavigate={setActive} />
        )}
        {active === 'SET' && (
          <SettingsView
            settings={settings}
            onSettingsUpdated={(next) => {
              setSettings(next);
              setRefreshToken((n) => n + 1);
            }}
            onRefreshAll={() => void handleRefreshAll()}
          />
        )}
      </main>

      <StatusBar
        health={health}
        online={online}
        lastGlobalRefresh={lastGlobalRefresh ?? health?.timestamp ?? null}
        autoRefreshSeconds={settings?.autoRefreshSeconds ?? 0}
        appVersion={appVersion}
      />
    </div>
  );
}
