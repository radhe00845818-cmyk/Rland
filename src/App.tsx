import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  CloudUpload,
  HelpCircle,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  Moon,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { ReceiptModal, type ReceiptModalState } from './components/ReceiptModal';
import { RLAND_LOGO } from './constants/logo';
import { useLedger } from './context/LedgerContext';
import type { NavId } from './types/ledger';
import { AddPartyView } from './views/AddPartyView';
import { BackupSecurityView } from './views/BackupSecurityView';
import { BusinessResearchView } from './views/BusinessResearchView';
import { DashboardView } from './views/DashboardView';
import { GiveReceiveMoneyView } from './views/GiveReceiveMoneyView';
import { LoanHistoryView } from './views/LoanHistoryView';
import { ManagePartiesView } from './views/ManagePartiesView';
import { RemindersView, type ReminderTab } from './views/RemindersView';

type SidebarItemId =
  | 'dashboard'
  | 'manage-parties'
  | 'give-udhaar'
  | 'receive-payment'
  | 'loan-history'
  | 'whatsapp-share'
  | 'reports-analytics'
  | 'backup'
  | 'settings'
  | 'help-support';

interface SidebarItem {
  id: SidebarItemId;
  label: string;
  hi: string;
  icon: React.FC<{ className?: string }>;
  section: 'core' | 'tools';
}

const SIDEBAR_ITEMS: SidebarItem[] = [
  { id: 'dashboard', label: 'Dashboard', hi: 'डैशबोर्ड', icon: LayoutDashboard, section: 'core' },
  { id: 'manage-parties', label: 'Party Management', hi: 'पार्टी प्रबंधन', icon: Users, section: 'core' },
  { id: 'give-udhaar', label: 'Give Udhaar', hi: 'उधार दें', icon: ArrowUpRight, section: 'core' },
  { id: 'receive-payment', label: 'Receive Payment', hi: 'पैसे लें', icon: ArrowDownLeft, section: 'core' },
  { id: 'loan-history', label: 'Transaction History', hi: 'लेन-देन इतिहास', icon: History, section: 'core' },
  { id: 'whatsapp-share', label: 'WhatsApp Share', hi: 'व्हाट्सएप शेयर', icon: MessageCircle, section: 'core' },
  { id: 'reports-analytics', label: 'Reports & Analytics', hi: 'रिपोर्ट और विश्लेषण', icon: BarChart3, section: 'tools' },
  { id: 'backup', label: 'Backup & Security', hi: 'बैकअप और सुरक्षा', icon: ShieldCheck, section: 'tools' },
  { id: 'settings', label: 'Settings', hi: 'सेटिंग्स', icon: Settings, section: 'tools' },
  { id: 'help-support', label: 'Help & Support', hi: 'सहायता और समर्थन', icon: HelpCircle, section: 'tools' },
];

const VALID_NAV_IDS = new Set<NavId>([
  'dashboard',
  'add-party',
  'manage-parties',
  'money',
  'loan-history',
  'reminders',
  'backup',
  'research',
]);

function parseHashRoute(): {
  nav: NavId;
  moneyTab?: 'give' | 'receive';
  reminderTab?: ReminderTab;
} | null {
  const raw = window.location.hash.slice(1);
  if (!raw) return null;
  if (raw === 'give-udhaar') return { nav: 'money', moneyTab: 'give' };
  if (raw === 'receive-payment') return { nav: 'money', moneyTab: 'receive' };
  if (raw === 'whatsapp-share') return { nav: 'reminders', reminderTab: 'contacts' };
  if (raw === 'settings') return { nav: 'reminders', reminderTab: 'settings' };
  if (raw === 'reports-analytics') return { nav: 'dashboard' };
  if (VALID_NAV_IDS.has(raw as NavId)) return { nav: raw as NavId };
  return null;
}

export default function App() {
  const {
    user,
    authReady,
    dataLoading,
    logout,
    legacyBundle,
    dismissLegacyBanner,
    importBundle,
    toastMessage,
    showToast,
  } = useLedger();

  const initialRoute = parseHashRoute();
  const [activeNav, setActiveNav] = useState<NavId>(() => initialRoute?.nav || 'dashboard');
  const [didInitialDefault, setDidInitialDefault] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [reportsHighlight, setReportsHighlight] = useState(false);

  const [selectedPartyId, setSelectedPartyId] = useState('');
  const [showPartyDetail, setShowPartyDetail] = useState(false);
  const [moneyTab, setMoneyTab] = useState<'give' | 'receive'>(
    () => initialRoute?.moneyTab || 'give',
  );
  const [reminderTab, setReminderTab] = useState<ReminderTab>(
    () => initialRoute?.reminderTab || 'contacts',
  );
  const [receiptModal, setReceiptModal] = useState<ReceiptModalState>(null);
  const [importingLegacy, setImportingLegacy] = useState(false);

  // Light / Dark theme toggle
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('rland.theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('rland.theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  // Reset transient UI state whenever the signed-in account changes or signs out
  useEffect(() => {
    setSelectedPartyId('');
    setShowPartyDetail(false);
    setReceiptModal(null);
    setHelpOpen(false);
    setMenuOpen(false);
    setReportsHighlight(false);
    setDidInitialDefault(false);
  }, [user?.uid]);

  // Default landing view: Dashboard (respecting explicit hash routes)
  useEffect(() => {
    if (!authReady || dataLoading || !user || didInitialDefault) return;
    const hashRoute = parseHashRoute();
    if (hashRoute) {
      setActiveNav(hashRoute.nav);
      if (hashRoute.moneyTab) setMoneyTab(hashRoute.moneyTab);
      if (hashRoute.reminderTab) setReminderTab(hashRoute.reminderTab);
    } else {
      setActiveNav('dashboard');
    }
    setDidInitialDefault(true);
  }, [authReady, dataLoading, user, didInitialDefault]);

  useEffect(() => {
    const onHash = () => {
      const h = parseHashRoute();
      if (!h) return;
      setActiveNav(h.nav);
      if (h.moneyTab) setMoneyTab(h.moneyTab);
      if (h.reminderTab) setReminderTab(h.reminderTab);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const titles: Record<NavId, string> = {
      dashboard: 'Dashboard',
      'add-party': 'Add Party',
      'manage-parties': 'Party Management',
      money: moneyTab === 'receive' ? 'Receive Payment' : 'Give Udhaar',
      'loan-history': 'Transaction History',
      reminders: reminderTab === 'settings' ? 'Settings' : 'WhatsApp Share',
      backup: 'Backup & Security',
      research: 'Business Research',
    };
    document.title = `${titles[activeNav] || 'Dashboard'} · R.LAND`;
  }, [activeNav, moneyTab, reminderTab]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (helpOpen) setHelpOpen(false);
        else if (menuOpen) setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen, helpOpen]);

  const navigate = useCallback(
    (
      nav: NavId,
      opts?: {
        reminderTab?: ReminderTab;
        moneyTab?: 'give' | 'receive';
        keepDetail?: boolean;
        hashOverride?: string;
      },
    ) => {
      setActiveNav(nav);
      setReportsHighlight(false);
      if (opts?.reminderTab) setReminderTab(opts.reminderTab);
      if (opts?.moneyTab) setMoneyTab(opts.moneyTab);
      if (!opts?.keepDetail) setShowPartyDetail(false);
      setMenuOpen(false);
      const targetHash = `#${opts?.hashOverride || nav}`;
      if (window.location.hash !== targetHash) {
        window.history.replaceState(null, '', targetHash);
      }
      window.scrollTo(0, 0);
    },
    [],
  );

  const handleSidebarClick = useCallback(
    (itemId: SidebarItemId) => {
      switch (itemId) {
        case 'dashboard':
          navigate('dashboard');
          break;
        case 'manage-parties':
          navigate('manage-parties');
          break;
        case 'give-udhaar':
          navigate('money', { moneyTab: 'give', hashOverride: 'give-udhaar' });
          break;
        case 'receive-payment':
          navigate('money', { moneyTab: 'receive', hashOverride: 'receive-payment' });
          break;
        case 'loan-history':
          navigate('loan-history');
          break;
        case 'whatsapp-share':
          navigate('reminders', { reminderTab: 'contacts', hashOverride: 'whatsapp-share' });
          break;
        case 'reports-analytics':
          setActiveNav('dashboard');
          setReportsHighlight(true);
          setShowPartyDetail(false);
          setMenuOpen(false);
          if (window.location.hash !== '#reports-analytics') {
            window.history.replaceState(null, '', '#reports-analytics');
          }
          window.setTimeout(() => {
            const el = document.getElementById('business-overview-analytics');
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 60);
          break;
        case 'backup':
          navigate('backup');
          break;
        case 'settings':
          navigate('reminders', { reminderTab: 'settings', hashOverride: 'settings' });
          break;
        case 'help-support':
          setMenuOpen(false);
          setHelpOpen(true);
          break;
      }
    },
    [navigate],
  );

  const isSidebarItemActive = (itemId: SidebarItemId): boolean => {
    if (helpOpen) return itemId === 'help-support';
    switch (itemId) {
      case 'dashboard':
        return activeNav === 'dashboard' && !reportsHighlight;
      case 'reports-analytics':
        return activeNav === 'dashboard' && reportsHighlight;
      case 'manage-parties':
        return activeNav === 'manage-parties' || activeNav === 'add-party';
      case 'give-udhaar':
        return activeNav === 'money' && moneyTab === 'give';
      case 'receive-payment':
        return activeNav === 'money' && moneyTab === 'receive';
      case 'loan-history':
        return activeNav === 'loan-history';
      case 'whatsapp-share':
        return activeNav === 'reminders' && reminderTab !== 'settings';
      case 'backup':
        return activeNav === 'backup';
      case 'settings':
        return activeNav === 'reminders' && reminderTab === 'settings';
      case 'help-support':
        return false;
    }
  };

  const handleImportLegacy = async () => {
    if (!legacyBundle || importingLegacy) return;
    setImportingLegacy(true);
    try {
      const res = await importBundle(legacyBundle, 'merge', true);
      showToast(
        `Imported ${res.parties} parties and ${res.transactions} transactions to your cloud account.`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to import local records.');
    } finally {
      setImportingLegacy(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen grid place-items-center bg-[var(--rl-bg)] text-[var(--rl-ink)]">
        <div className="flex flex-col items-center gap-3">
          <img src={RLAND_LOGO} alt="R.LAND logo" className="w-14 h-14 object-contain" />
          <p className="text-sm font-semibold text-[var(--rl-mut)]">Loading R.LAND…</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  const coreItems = SIDEBAR_ITEMS.filter((i) => i.section === 'core');
  const toolItems = SIDEBAR_ITEMS.filter((i) => i.section === 'tools');

  return (
    <div key={user.uid} className="min-h-screen bg-[var(--rl-bg)] text-[var(--rl-ink)]">
      {/* Mobile Scrim */}
      {menuOpen && (
        <div
          className="rl-no-print fixed inset-0 z-30 bg-[#06101C]/60 backdrop-blur-[1px] lg:hidden"
          onClick={() => setMenuOpen(false)}
        />
      )}

      {/* Navy-Blue & Gold Sidebar (256px desktop, slide-over drawer on mobile) */}
      <aside
        aria-label="Main navigation"
        className={`rl-no-print fixed left-0 top-0 bottom-0 w-[min(300px,86vw)] lg:w-[256px] bg-[#10243A] text-[#C2D1E0] border-r border-[#F2C230]/20 px-3.5 pt-[calc(env(safe-area-inset-top,0px)+18px)] pb-[calc(env(safe-area-inset-bottom,0px)+16px)] flex flex-col gap-4 z-40 overflow-y-auto transition-transform duration-200 ease-out ${
          menuOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand Header with Gold Accent Divider */}
        <div className="flex items-center gap-3 px-1.5 pb-3.5 border-b border-[#F2C230]/25">
          <button
            type="button"
            onClick={() => navigate('dashboard')}
            className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
          >
            <img
              src={RLAND_LOGO}
              alt="R.LAND logo"
              className="w-[46px] h-[46px] object-contain shrink-0"
            />
            <div className="min-w-0">
              <div className="text-white font-extrabold text-[18px] tracking-[0.06em] leading-tight">
                R.LAND
              </div>
              <div className="text-[11.5px] font-semibold text-[#F2C230] truncate">
                Udhaar &amp; Loan Ledger
              </div>
            </div>
          </button>
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setMenuOpen(false)}
            className="lg:hidden ml-auto w-9 h-9 rounded-[10px] bg-white/10 hover:bg-white/20 text-white grid place-items-center cursor-pointer shrink-0"
          >
            <X className="w-[18px] h-[18px]" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            {coreItems.map((item) => {
              const Icon = item.icon;
              const active = isSidebarItemActive(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => handleSidebarClick(item.id)}
                  className={`flex items-center gap-3 w-full text-left px-3 py-2 rounded-[10px] transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#1D3956] text-white shadow-[inset_3px_0_0_#F2C230]'
                      : 'text-[#C2D1E0] hover:bg-white/[0.07] hover:text-white'
                  }`}
                >
                  <Icon
                    className={`w-[18px] h-[18px] shrink-0 ${
                      active ? 'text-[#F2C230]' : 'text-[#92A8BF]'
                    }`}
                  />
                  <span className="min-w-0">
                    <strong className="block font-semibold leading-tight text-[13.5px] whitespace-nowrap truncate">
                      {item.label}
                    </strong>
                    <small
                      className={`block text-[11px] font-medium truncate ${
                        active ? 'text-[#F2C230]/90' : 'text-[#849BB3]'
                      }`}
                    >
                      {item.hi}
                    </small>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="h-px bg-white/10 mx-1.5" />

          <div className="flex flex-col gap-1">
            {toolItems.map((item) => {
              const Icon = item.icon;
              const active = isSidebarItemActive(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => handleSidebarClick(item.id)}
                  className={`flex items-center gap-3 w-full text-left px-3 py-2 rounded-[10px] transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#1D3956] text-white shadow-[inset_3px_0_0_#F2C230]'
                      : 'text-[#C2D1E0] hover:bg-white/[0.07] hover:text-white'
                  }`}
                >
                  <Icon
                    className={`w-[18px] h-[18px] shrink-0 ${
                      active ? 'text-[#F2C230]' : 'text-[#92A8BF]'
                    }`}
                  />
                  <span className="min-w-0">
                    <strong className="block font-semibold leading-tight text-[13.5px] whitespace-nowrap truncate">
                      {item.label}
                    </strong>
                    <small
                      className={`block text-[11px] font-medium truncate ${
                        active ? 'text-[#F2C230]/90' : 'text-[#849BB3]'
                      }`}
                    >
                      {item.hi}
                    </small>
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Bottom Account & Theme Card */}
        <div className="mt-auto pt-2 space-y-2">
          <div className="p-3 rounded-[10px] bg-white/[0.06] border border-[#F2C230]/15 text-xs text-[#9DB0C4] space-y-2">
            <div className="truncate text-white font-semibold">
              {user.displayName || 'R.LAND Account'}
            </div>
            <div className="truncate text-[11px]">{user.email}</div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-[8px] bg-white/10 hover:bg-white/15 text-white font-semibold text-xs cursor-pointer"
              >
                {darkMode ? <Sun className="w-3.5 h-3.5 text-[#F2C230]" /> : <Moon className="w-3.5 h-3.5 text-[#F2C230]" />}
                {darkMode ? 'Light' : 'Dark'}
              </button>
              <button
                type="button"
                onClick={() => {
                  void logout().catch((err: unknown) => {
                    console.error('Sign out failed:', err);
                    showToast('साइन आउट नहीं हो सका। कृपया फिर प्रयास करें।');
                  });
                }}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-[8px] bg-white/10 hover:bg-white/15 text-white font-semibold text-xs cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Wrapper */}
      <div className="lg:ml-[256px] min-h-screen">
        {/* Mobile Top Bar (hidden on desktop >= 1024px) */}
        <header className="rl-no-print lg:hidden sticky top-0 z-20 flex items-center gap-3 px-4 py-2.5 pt-[calc(env(safe-area-inset-top,0px)+10px)] bg-[#10243A] text-white border-b border-[#F2C230]/25">
          <button
            type="button"
            aria-label="Open menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
            className="w-10 h-10 rounded-[10px] border border-white/15 bg-white/10 hover:bg-white/15 text-white grid place-items-center cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => navigate('dashboard')}
            className="flex items-center gap-2 font-extrabold tracking-[0.06em] whitespace-nowrap cursor-pointer"
          >
            <img src={RLAND_LOGO} alt="" className="w-8 h-8 object-contain" />
            <span>R.LAND</span>
          </button>
          <span className="flex-1" />
          <button
            type="button"
            aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            onClick={() => setDarkMode((d) => !d)}
            className="w-10 h-10 rounded-[10px] border border-white/15 bg-white/10 hover:bg-white/15 text-[#F2C230] grid place-items-center cursor-pointer shrink-0"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </header>

        <main className="rl-no-print px-3.5 sm:px-6 lg:px-8 pt-5 sm:pt-7 pb-12 max-w-[1360px]">
          {/* Legacy LocalStorage Migration Banner */}
          {legacyBundle && (
            <div className="mb-5 rl-card p-4 border-[#F2B705] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <CloudUpload className="w-5 h-5 text-[var(--rl-acc)] shrink-0 mt-0.5" />
                <div className="text-sm">
                  <strong>Existing local R.LAND data detected on this device</strong>
                  <div className="text-xs text-[var(--rl-mut)] tabular-nums">
                    {legacyBundle.parties.length} parties · {legacyBundle.transactions.length}{' '}
                    transactions · {legacyBundle.contacts.length} contacts — import into your cloud
                    account?
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={importingLegacy}
                  onClick={() => void handleImportLegacy()}
                  className="px-3.5 py-2 rounded-[10px] bg-[var(--rl-steel)] hover:bg-[var(--rl-navy)] text-white font-semibold text-xs cursor-pointer whitespace-nowrap"
                >
                  {importingLegacy ? 'Importing…' : 'Import to Cloud'}
                </button>
                <button
                  type="button"
                  onClick={dismissLegacyBanner}
                  className="px-3 py-2 rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-xs cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {dataLoading ? (
            <div className="space-y-5">
              <div className="h-8 w-48 rounded-lg bg-[var(--rl-soft)] animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {[0, 1, 2, 3].map((k) => (
                  <div key={k} className="rl-card p-5 space-y-3">
                    <div className="h-4 w-28 rounded bg-[var(--rl-soft)] animate-pulse" />
                    <div className="h-7 w-32 rounded bg-[var(--rl-soft)] animate-pulse" />
                    <div className="h-3 w-36 rounded bg-[var(--rl-soft)] animate-pulse" />
                  </div>
                ))}
              </div>
              <div className="rl-card p-5 space-y-3">
                <div className="h-48 rounded-lg bg-[var(--rl-soft)] animate-pulse" />
              </div>
            </div>
          ) : (
            <>
              {activeNav === 'dashboard' && (
                <DashboardView
                  onNavigate={(n, opts) => navigate(n, opts)}
                  onOpenMoney={(tab, partyId) => {
                    if (partyId) setSelectedPartyId(partyId);
                    setMoneyTab(tab);
                    navigate('money', {
                      moneyTab: tab,
                      hashOverride: tab === 'receive' ? 'receive-payment' : 'give-udhaar',
                    });
                  }}
                  onSelectPartyDetail={(partyId) => {
                    setSelectedPartyId(partyId);
                    setShowPartyDetail(true);
                    navigate('loan-history', { keepDetail: true });
                  }}
                  onOpenReceipt={(txId) => setReceiptModal({ type: 'receipt', txId })}
                />
              )}

              {activeNav === 'add-party' && <AddPartyView />}

              {activeNav === 'manage-parties' && (
                <ManagePartiesView
                  onNavigate={(n) => navigate(n)}
                  onViewPartyHistory={(partyId) => {
                    setSelectedPartyId(partyId);
                    setShowPartyDetail(true);
                    navigate('loan-history', { keepDetail: true });
                  }}
                />
              )}

              {activeNav === 'money' && (
                <GiveReceiveMoneyView
                  selectedPartyId={selectedPartyId}
                  onSelectPartyId={setSelectedPartyId}
                  moneyTab={moneyTab}
                  onChangeMoneyTab={setMoneyTab}
                  onNavigate={(n, opts) => navigate(n, opts)}
                  onOpenPrintReceipt={(txId) =>
                    setReceiptModal({ type: 'receipt', txId, autoPrint: true })
                  }
                  onOpenShareReceipt={(txId, who) => setReceiptModal({ type: 'share', txId, who })}
                />
              )}

              {activeNav === 'loan-history' && (
                <LoanHistoryView
                  selectedPartyId={selectedPartyId}
                  showDetail={showPartyDetail}
                  onSelectPartyDetail={(partyId) => {
                    setSelectedPartyId(partyId);
                    setShowPartyDetail(true);
                    window.scrollTo(0, 0);
                  }}
                  onBackToList={() => setShowPartyDetail(false)}
                  onQuickMoney={(partyId, tab) => {
                    setSelectedPartyId(partyId);
                    setMoneyTab(tab);
                    navigate('money', {
                      moneyTab: tab,
                      hashOverride: tab === 'receive' ? 'receive-payment' : 'give-udhaar',
                    });
                  }}
                  onOpenReceipt={(txId) => setReceiptModal({ type: 'receipt', txId })}
                  onNavigate={(n) => navigate(n)}
                />
              )}

              {activeNav === 'reminders' && (
                <RemindersView
                  activeTab={reminderTab}
                  onChangeTab={setReminderTab}
                  selectedPartyId={selectedPartyId}
                  onSelectPartyId={setSelectedPartyId}
                  onNavigate={(n) => navigate(n)}
                />
              )}

              {activeNav === 'backup' && <BackupSecurityView />}

              {activeNav === 'research' && <BusinessResearchView />}
            </>
          )}
        </main>
      </div>

      {/* Help & Support Modal */}
      {helpOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="help-modal-title"
          className="rl-no-print fixed inset-0 z-50 bg-[#06101C]/60 flex items-center justify-center p-4"
          onClick={() => setHelpOpen(false)}
        >
          <div
            className="rl-card w-full max-w-[540px] p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--rl-line)]">
              <div className="flex items-center gap-3">
                <img src={RLAND_LOGO} alt="R.LAND logo" className="w-9 h-9 object-contain" />
                <div>
                  <h2 id="help-modal-title" className="text-base font-extrabold text-[var(--rl-ink)]">
                    Help &amp; Support · सहायता और समर्थन
                  </h2>
                  <p className="text-xs text-[var(--rl-mut)]">R.LAND Business Ledger Quick Guide</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close help"
                onClick={() => setHelpOpen(false)}
                className="w-9 h-9 rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] grid place-items-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-sm text-[var(--rl-ink)]">
              <div>
                <p className="font-bold">1. Parties &amp; Opening Balances</p>
                <p className="text-xs text-[var(--rl-mut)] mt-0.5">
                  Add customers or businesses via Party Management. Opening balances are locked once
                  saved so your audit trail stays accurate.
                </p>
              </div>
              <div>
                <p className="font-bold">2. Give Udhaar, Receive Payment &amp; Receipts</p>
                <p className="text-xs text-[var(--rl-mut)] mt-0.5">
                  Record entries with a 10-second duplicate guard, then immediately print A4 PDF
                  receipts or share them on WhatsApp.
                </p>
              </div>
              <div>
                <p className="font-bold">3. Cloud Security &amp; Offline Backups</p>
                <p className="text-xs text-[var(--rl-mut)] mt-0.5">
                  All records sync securely to your signed-in account ({user.email}). Download full
                  JSON backups or Excel-compatible CSV exports anytime from Backup &amp; Security.
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-[var(--rl-line)] flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setHelpOpen(false);
                  navigate('research');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[10px] bg-[#10243A] hover:bg-[#1A3552] dark:bg-[#F2C230] dark:text-[#10243A] text-white text-xs font-semibold cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Open Business Research
              </button>
              <button
                type="button"
                onClick={() => {
                  setHelpOpen(false);
                  navigate('backup');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] text-xs font-semibold cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Backup &amp; Restore
              </button>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                className="ml-auto px-3.5 py-2 min-h-[40px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Receipt Preview & WhatsApp Share Modal */}
      <ReceiptModal
        modal={receiptModal}
        onClose={() => setReceiptModal(null)}
        onSwitchToShare={(txId, who) => setReceiptModal({ type: 'share', txId, who })}
        onSwitchToPrint={(txId) => setReceiptModal({ type: 'receipt', txId, autoPrint: true })}
        onNavigate={(n, opts) => navigate(n, opts)}
      />

      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="rl-no-print fixed left-1/2 -translate-x-1/2 bottom-[calc(env(safe-area-inset-bottom,0px)+20px)] bg-[#10243A] text-white px-4 py-2.5 rounded-[10px] z-50 text-[13.5px] max-w-[90vw] text-center shadow-lg border border-[#F2C230]/40"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
