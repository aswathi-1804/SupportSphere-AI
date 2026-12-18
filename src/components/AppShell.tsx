import { useState, type ReactNode } from 'react';
import {
  Activity,
  BookOpen,
  Bot,
  Brain,
  CheckSquare,
  Cpu,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Settings,
  Sun,
  Ticket,
  Wrench,
  Workflow,
  X,
} from 'lucide-react';
import { SupportSphereLogo } from './Logo';
import type { AuthUser, HealthStatus } from '../lib/api';

export type NavPageId =
  | 'dashboard'
  | 'workspace'
  | 'tickets'
  | 'knowledge'
  | 'agents'
  | 'tools'
  | 'memory'
  | 'automation'
  | 'monitor'
  | 'evaluation'
  | 'settings';

export const NAV_ITEMS: Array<{ id: NavPageId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'workspace', label: 'AI Support Workspace', icon: MessageSquare },
  { id: 'tickets', label: 'Ticket Management', icon: Ticket },
  { id: 'knowledge', label: 'Knowledge Base', icon: BookOpen },
  { id: 'agents', label: 'AI Agent Center', icon: Bot },
  { id: 'tools', label: 'Diagnostic Tools', icon: Wrench },
  { id: 'memory', label: 'Memory Center', icon: Brain },
  { id: 'automation', label: 'Automation Studio', icon: Workflow },
  { id: 'monitor', label: 'Execution Monitor', icon: Activity },
  { id: 'evaluation', label: 'Evaluation Center', icon: CheckSquare },
  { id: 'settings', label: 'Settings', icon: Settings },
];

interface AppShellProps {
  activePage: NavPageId;
  onNavigate: (page: NavPageId) => void;
  darkMode: boolean;
  onToggleTheme: () => void;
  user: AuthUser | null;
  health: HealthStatus | null;
  onOpenAuth: () => void;
  onSignOut: () => void;
  children: ReactNode;
}

export function AppShell({
  activePage,
  onNavigate,
  darkMode,
  onToggleTheme,
  user,
  health,
  onOpenAuth,
  onSignOut,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const currentNav = NAV_ITEMS.find((n) => n.id === activePage) || NAV_ITEMS[0];

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#0B1221] text-slate-200 select-none">
      {/* Brand Lockup */}
      <div className="flex items-center gap-3 px-5 py-5 border-b border-slate-800/80">
        <SupportSphereLogo className="w-8 h-8 shrink-0" />
        <span className="font-display font-semibold text-base tracking-tight text-white whitespace-nowrap">
          SupportSphere AI
        </span>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Primary Navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = item.id === activePage;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onNavigate(item.id);
                setMobileOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors text-left ${
                active
                  ? 'bg-gradient-to-r from-blue-600/25 to-violet-600/20 text-white border border-blue-500/30'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 border border-transparent'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-400' : 'text-slate-400'}`} />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Bottom Workspace User Info */}
      <div className="p-4 border-t border-slate-800/80 space-y-3">
        {health && !health.geminiConfigured && (
          <button
            type="button"
            onClick={() => {
              onNavigate('settings');
              setMobileOpen(false);
            }}
            className="w-full text-left px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 hover:bg-amber-500/15 transition-colors"
          >
            Gemini API key not configured. Check Settings.
          </button>
        )}

        {user ? (
          <div className="flex items-center justify-between gap-2 px-2 py-1.5">
            <div className="min-w-0">
              <div className="text-xs font-medium text-white truncate">{user.name}</div>
              <div className="text-[11px] text-slate-400 truncate">
                {user.role === 'admin' ? 'Administrator' : 'Support User'} · {user.email}
              </div>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              title="Sign out"
              className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 shrink-0"
              aria-label="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>{health && !health.hasAdmin ? 'Setup Admin / Sign In' : 'Sign In'}</span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[252px] shrink-0 border-r border-slate-200 dark:border-slate-800">
        <div className="sticky top-0 h-screen">{SidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="w-[260px] h-full shadow-2xl">{SidebarContent}</div>
          <div className="flex-1 bg-slate-950/60" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Workspace Bar */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 px-4 sm:px-8 h-16 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(!mobileOpen)}
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Toggle navigation"
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 dark:text-slate-500 hidden sm:inline">SupportSphere</span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
              <h1 className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
                {currentNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {health && (
              <div className="hidden md:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 pr-2 border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
                <Cpu className="w-3.5 h-3.5 text-violet-500" />
                <span>{health.geminiModel}</span>
              </div>
            )}

            <button
              type="button"
              onClick={onToggleTheme}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              title={darkMode ? 'Light mode' : 'Dark mode'}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {!user && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                {health && !health.hasAdmin ? 'Claim Admin' : 'Sign In'}
              </button>
            )}
          </div>
        </header>

        {/* Main Page Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-[1320px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
