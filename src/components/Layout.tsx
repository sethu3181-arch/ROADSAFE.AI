import React, { useState } from 'react';
import {
  HelpCircle,
  Home,
  Lock,
  Menu,
  Navigation,
  Radio,
  Settings,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { ModuleId } from '../types/roadshield';

export interface NavItem {
  id: ModuleId;
  label: string;
  group: 'primary' | 'system';
  icon: React.ComponentType<{ className?: string }>;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Drive Home', group: 'primary', icon: Home },
  { id: 'route', label: 'Navigation', group: 'primary', icon: Navigation },
  { id: 'guardian', label: 'Live Guardian', group: 'primary', icon: Radio },
  { id: 'safety', label: 'Safety Protocol', group: 'primary', icon: ShieldAlert },
  { id: 'settings', label: 'Settings & Permissions', group: 'system', icon: Settings },
  { id: 'help', label: 'Help & Support', group: 'system', icon: HelpCircle },
];

interface LayoutProps {
  activeModule: ModuleId;
  onSelectModule: (id: ModuleId) => void;
  liveLocationLabel: string | null;
  drivingActive: boolean;
  alertCount: number;
  onOpenAssistant: () => void;
  onOpenAdmin: () => void;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({
  activeModule,
  onSelectModule,
  liveLocationLabel,
  drivingActive,
  alertCount,
  onOpenAssistant,
  onOpenAdmin,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  const pageTitle =
    activeModule === 'admin'
      ? 'Developer & Engineering Console'
      : (NAV_ITEMS.find((n) => n.id === activeModule)?.label ?? 'Drive Home');

  const handleNav = (id: ModuleId) => {
    onSelectModule(id);
    setMobileOpen(false);
  };

  const primaryItems = NAV_ITEMS.filter((i) => i.group === 'primary');
  const systemItems = NAV_ITEMS.filter((i) => i.group === 'system');

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-[#1B1D1F] border-r border-[#2E3135]">
      <div className="flex items-center justify-between px-5 py-5 border-b border-[#2E3135]">
        <button
          type="button"
          onClick={() => handleNav('dashboard')}
          className="flex items-center gap-3 text-left rounded-md"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#F5D500] text-[#101112]">
            <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 2L4 5v6c0 5.5 3.4 9.7 8 11 4.6-1.3 8-5.5 8-11V5l-8-3z" />
              <path d="M10 17l1-9" />
              <path d="M14 17l-1-9" />
            </svg>
          </span>
          <div className="min-w-0">
            <div className="font-display text-[15px] font-bold tracking-wide text-[#F4F4F0] whitespace-nowrap leading-none">
              ROADSHIELD
            </div>
            <div className="text-[10px] text-[#969B9A] mt-1 leading-none whitespace-nowrap">
              Navigation &amp; Safety
            </div>
          </div>
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-md text-[#969B9A] hover:text-[#F4F4F0] hover:bg-[#2A2D31]"
          aria-label="Close navigation menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Main navigation">
        <div className="space-y-1">
          {primaryItems.map((item) => {
            const Icon = item.icon;
            const active = item.id === activeModule;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-md text-[13px] font-medium transition-colors text-left whitespace-nowrap ${
                  active
                    ? 'bg-[#F5D500]/12 text-[#F5D500] border border-[#F5D500]/25'
                    : 'text-[#969B9A] hover:bg-[#25282B] hover:text-[#F4F4F0] border border-transparent'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#F5D500]' : 'text-[#73787A]'}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'guardian' && alertCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-[#E05252] text-[#FFFFFF] text-[10px] font-semibold">
                    {alertCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="border-t border-[#2E3135] pt-3 space-y-1">
          {systemItems.map((item) => {
            const Icon = item.icon;
            const active = item.id === activeModule;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-md text-[13px] font-medium transition-colors text-left whitespace-nowrap ${
                  active
                    ? 'bg-[#F5D500]/12 text-[#F5D500] border border-[#F5D500]/25'
                    : 'text-[#969B9A] hover:bg-[#25282B] hover:text-[#F4F4F0] border border-transparent'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#F5D500]' : 'text-[#73787A]'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Drive Status Footer */}
      <div className="border-t border-[#2E3135] px-4 py-4 space-y-2 bg-[#16181A] text-xs">
        <div className="flex items-center justify-between">
          <span className="text-[#969B9A]">Driving Mode</span>
          <span className={drivingActive ? 'text-[#40B37E] font-medium' : 'text-[#969B9A]'}>
            {drivingActive ? 'Active' : 'Standby'}
          </span>
        </div>
        <div className="text-[11px] text-[#969B9A] truncate">
          {liveLocationLabel || 'Location not active'}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#101112] text-[#F4F4F0]">
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen">
        {renderSidebarContent()}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/65"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-72 max-w-[85vw] h-full shadow-2xl">
            {renderSidebarContent()}
          </div>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-[#1B1D1F]/92 backdrop-blur-md border-b border-[#2E3135] px-4 lg:px-7 h-15 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-md text-[#969B9A] hover:bg-[#2A2D31] hover:text-[#F4F4F0]"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="font-display text-base sm:text-[17px] font-semibold text-[#F4F4F0] truncate">
              {pageTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {liveLocationLabel && activeModule !== 'admin' && (
              <span className="hidden md:inline text-xs text-[#969B9A] truncate max-w-[220px]">
                {liveLocationLabel}
              </span>
            )}
            {activeModule !== 'admin' && (
              <button
                type="button"
                onClick={onOpenAssistant}
                className="h-8.5 px-3.5 text-xs font-semibold text-[#101112] bg-[#F5D500] hover:bg-[#D9B900] rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Assistant</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 lg:px-7 py-6">
          {children}
        </main>

        <footer className="border-t border-[#2E3135] bg-[#16181A] px-4 lg:px-7 py-4 text-[11px] text-[#969B9A] flex flex-wrap items-center justify-between gap-2 no-print">
          <span>RoadShield · Always follow posted road signs and drive safely.</span>
          <button
            type="button"
            onClick={onOpenAdmin}
            className="inline-flex items-center gap-1 text-[#73787A] hover:text-[#F4F4F0] transition-colors"
          >
            <Lock className="h-3 w-3" />
            <span>Developer Console</span>
          </button>
        </footer>
      </div>
    </div>
  );
};
