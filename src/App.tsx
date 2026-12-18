import { useEffect, useState } from 'react';
import { AppShell, type NavPageId } from './components/AppShell';
import { AuthModal } from './components/AuthModal';
import { api, setAuthToken, type AuthUser, type HealthStatus } from './lib/api';
import { AgentCenterPage } from './pages/AgentCenterPage';
import { AutomationStudioPage } from './pages/AutomationStudioPage';
import { DashboardPage } from './pages/DashboardPage';
import { DiagnosticToolsPage } from './pages/DiagnosticToolsPage';
import { EvaluationCenterPage } from './pages/EvaluationCenterPage';
import { ExecutionMonitorPage } from './pages/ExecutionMonitorPage';
import { KnowledgeBasePage } from './pages/KnowledgeBasePage';
import { MemoryCenterPage } from './pages/MemoryCenterPage';
import { SettingsPage } from './pages/SettingsPage';
import { SupportWorkspacePage } from './pages/SupportWorkspacePage';
import { TicketsPage } from './pages/TicketsPage';

export default function App() {
  const [activePage, setActivePage] = useState<NavPageId>('dashboard');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('supportsphere_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [user, setUser] = useState<AuthUser | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('supportsphere_theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage failures
    }
  }, [darkMode]);

  async function refreshHealth() {
    try {
      const h = await api.get<HealthStatus>('/api/health');
      setHealth(h);
    } catch {
      // Server starting or unavailable
    }
  }

  useEffect(() => {
    void refreshHealth();
  }, [user?.id]);

  function handleSignOut() {
    setAuthToken(null);
    setUser(null);
  }

  return (
    <>
      <AppShell
        activePage={activePage}
        onNavigate={setActivePage}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        user={user}
        health={health}
        onOpenAuth={() => setAuthModalOpen(true)}
        onSignOut={handleSignOut}
      >
        {activePage === 'dashboard' && (
          <DashboardPage user={user} onNavigate={setActivePage} onOpenAuth={() => setAuthModalOpen(true)} />
        )}
        {activePage === 'workspace' && (
          <SupportWorkspacePage user={user} onOpenAuth={() => setAuthModalOpen(true)} />
        )}
        {activePage === 'tickets' && (
          <TicketsPage user={user} onOpenAuth={() => setAuthModalOpen(true)} />
        )}
        {activePage === 'knowledge' && (
          <KnowledgeBasePage user={user} onOpenAuth={() => setAuthModalOpen(true)} />
        )}
        {activePage === 'agents' && (
          <AgentCenterPage
            user={user}
            health={health}
            onNavigate={setActivePage}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
        )}
        {activePage === 'tools' && (
          <DiagnosticToolsPage user={user} onOpenAuth={() => setAuthModalOpen(true)} />
        )}
        {activePage === 'memory' && (
          <MemoryCenterPage user={user} onOpenAuth={() => setAuthModalOpen(true)} />
        )}
        {activePage === 'automation' && (
          <AutomationStudioPage user={user} onOpenAuth={() => setAuthModalOpen(true)} />
        )}
        {activePage === 'monitor' && (
          <ExecutionMonitorPage user={user} onOpenAuth={() => setAuthModalOpen(true)} />
        )}
        {activePage === 'evaluation' && (
          <EvaluationCenterPage user={user} onOpenAuth={() => setAuthModalOpen(true)} />
        )}
        {activePage === 'settings' && (
          <SettingsPage
            user={user}
            darkMode={darkMode}
            onToggleTheme={() => setDarkMode((d) => !d)}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
        )}
      </AppShell>

      <AuthModal
        open={authModalOpen}
        hasAdmin={Boolean(health?.hasAdmin)}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(u) => {
          setUser(u);
          void refreshHealth();
        }}
      />
    </>
  );
}
