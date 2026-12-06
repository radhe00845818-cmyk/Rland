import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Bell,
  CalendarClock,
  Download,
  FileText,
  IndianRupee,
  MessageCircle,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import type { NavId, Party } from '../types/ledger';
import type { ReminderTab } from './RemindersView';
import {
  computeBalance,
  formatDate,
  formatDateTime,
  formatMobile,
  initialsOf,
  inr2,
  nameOf,
  parseIsoDate,
  refOf,
  round2,
} from '../utils/ledger';

type ChartRange = '6m' | '12m' | '30d';

interface ChartBucket {
  key: string;
  label: string;
  fullLabel: string;
  udhaar: number;
  payment: number;
}

interface DashboardViewProps {
  onNavigate: (
    nav: NavId,
    opts?: { reminderTab?: ReminderTab; keepDetail?: boolean },
  ) => void;
  onOpenMoney: (tab: 'give' | 'receive', partyId?: string) => void;
  onSelectPartyDetail: (partyId: string) => void;
  onOpenReceipt: (txId: string) => void;
}

function compactInr(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e7) return `₹${(value / 1e7).toFixed(1).replace(/\.0$/, '')}Cr`;
  if (abs >= 1e5) return `₹${(value / 1e5).toFixed(1).replace(/\.0$/, '')}L`;
  if (abs >= 1e3) return `₹${(value / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
  return `₹${Math.round(value)}`;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const DashboardView: React.FC<DashboardViewProps> = ({
  onNavigate,
  onOpenMoney,
  onSelectPartyDetail,
  onOpenReceipt,
}) => {
  const {
    user,
    parties,
    removedParties,
    allParties,
    transactions,
    schedules,
    contacts,
  } = useLedger();

  const [chartRange, setChartRange] = useState<ChartRange>('6m');
  const [activeBucketKey, setActiveBucketKey] = useState<string | null>(null);
  const [partyFilter, setPartyFilter] = useState<'due' | 'all'>('due');

  const partyById = useMemo(() => {
    const map = new Map<string, Party>();
    allParties.forEach((p) => map.set(p.id, p));
    return map;
  }, [allParties]);

  // Core KPI metrics computed strictly from real Firestore records
  const summary = useMemo(() => {
    const activeIds = new Set(parties.map((p) => p.id));
    let openingTotal = 0;
    let udhaarTxTotal = 0;
    let udhaarTxCount = 0;
    let receivedTotal = 0;
    let receivedCount = 0;

    parties.forEach((p) => {
      openingTotal += Number(p.balance) || 0;
    });

    transactions.forEach((t) => {
      if (!activeIds.has(t.pid)) return;
      if (t.kind === 'payment') {
        receivedTotal += t.amount;
        receivedCount += 1;
      } else {
        udhaarTxTotal += t.amount;
        udhaarTxCount += 1;
      }
    });

    const totalUdhaar = round2(openingTotal + udhaarTxTotal);
    const totalReceived = round2(receivedTotal);

    let currentDue = 0;
    let partiesWithDue = 0;
    const partyStats = parties.map((p) => {
      const pOpening = Number(p.balance) || 0;
      let pUdhaar = pOpening;
      let pReceived = 0;
      let pTxCount = 0;
      transactions.forEach((t) => {
        if (t.pid !== p.id) return;
        pTxCount += 1;
        if (t.kind === 'payment') pReceived += t.amount;
        else pUdhaar += t.amount;
      });
      const due = computeBalance(p, transactions);
      currentDue = round2(currentDue + due);
      if (due > 0) partiesWithDue += 1;
      return {
        party: p,
        udhaar: round2(pUdhaar),
        received: round2(pReceived),
        due,
        txCount: pTxCount,
      };
    });

    partyStats.sort((a, b) => {
      if (b.due !== a.due) return b.due - a.due;
      return nameOf(a.party).localeCompare(nameOf(b.party));
    });

    const businessCount = parties.filter((p) => p.type === 'business').length;
    const individualCount = parties.length - businessCount;
    const collectionPct =
      totalUdhaar > 0 ? Math.min(100, Math.round((totalReceived / totalUdhaar) * 100)) : 0;

    return {
      totalUdhaar,
      openingTotal: round2(openingTotal),
      udhaarTxCount,
      totalReceived,
      receivedCount,
      currentDue,
      partiesWithDue,
      totalParties: parties.length,
      businessCount,
      individualCount,
      collectionPct,
      partyStats,
    };
  }, [parties, transactions]);

  // Business Overview Chart buckets computed strictly from real transactions + opening balances
  const chartData = useMemo(() => {
    const activeIds = new Set(parties.map((p) => p.id));
    const now = new Date();
    const buckets: ChartBucket[] = [];
    const map = new Map<string, ChartBucket>();

    if (chartRange === '30d') {
      // 6 five-day buckets across the last 30 days
      const endDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      for (let i = 5; i >= 0; i--) {
        const bEnd = new Date(endDay);
        bEnd.setDate(endDay.getDate() - i * 5);
        const bStart = new Date(bEnd);
        bStart.setDate(bEnd.getDate() - 4);
        const key = `${i}`;
        const label = `${bStart.getDate()} ${MONTH_SHORT[bStart.getMonth()]}`;
        const fullLabel = `${bStart.getDate()} ${MONTH_SHORT[bStart.getMonth()]} – ${bEnd.getDate()} ${MONTH_SHORT[bEnd.getMonth()]}`;
        const bucket: ChartBucket = { key, label, fullLabel, udhaar: 0, payment: 0 };
        buckets.push(bucket);
        map.set(key, bucket);
      }

      const startWindow = new Date(endDay);
      startWindow.setDate(endDay.getDate() - 29);

      const addToDayBucket = (dateStr: string, kind: 'udhaar' | 'payment', amount: number) => {
        if (!dateStr || amount <= 0) return;
        const d = parseIsoDate(dateStr);
        const diffDays = Math.floor((endDay.getTime() - d.getTime()) / 86400000);
        if (diffDays < 0 || diffDays > 29) return;
        const idx = Math.floor(diffDays / 5);
        const bucket = map.get(String(idx));
        if (!bucket) return;
        if (kind === 'payment') bucket.payment = round2(bucket.payment + amount);
        else bucket.udhaar = round2(bucket.udhaar + amount);
      };

      parties.forEach((p) => {
        const ob = Number(p.balance) || 0;
        if (ob > 0 && p.added) {
          addToDayBucket(new Date(p.added).toLocaleDateString('en-CA'), 'udhaar', ob);
        }
      });
      transactions.forEach((t) => {
        if (!activeIds.has(t.pid)) return;
        addToDayBucket(t.date, t.kind, t.amount);
      });
    } else {
      const monthsCount = chartRange === '12m' ? 12 : 6;
      for (let i = monthsCount - 1; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        const label = MONTH_SHORT[d.getMonth()];
        const fullLabel = `${MONTH_SHORT[d.getMonth()]} ${d.getFullYear()}`;
        const bucket: ChartBucket = { key, label, fullLabel, udhaar: 0, payment: 0 };
        buckets.push(bucket);
        map.set(key, bucket);
      }

      parties.forEach((p) => {
        const ob = Number(p.balance) || 0;
        if (ob > 0 && p.added) {
          const addedDate = new Date(p.added);
          const key = `${addedDate.getFullYear()}-${String(addedDate.getMonth() + 1).padStart(2, '0')}`;
          const bucket = map.get(key);
          if (bucket) bucket.udhaar = round2(bucket.udhaar + ob);
        }
      });

      transactions.forEach((t) => {
        if (!activeIds.has(t.pid) || !t.date) return;
        const key = t.date.slice(0, 7);
        const bucket = map.get(key);
        if (!bucket) return;
        if (t.kind === 'payment') bucket.payment = round2(bucket.payment + t.amount);
        else bucket.udhaar = round2(bucket.udhaar + t.amount);
      });
    }

    const periodUdhaar = round2(buckets.reduce((s, b) => s + b.udhaar, 0));
    const periodPayment = round2(buckets.reduce((s, b) => s + b.payment, 0));
    const maxVal = Math.max(...buckets.map((b) => Math.max(b.udhaar, b.payment)), 0);

    return {
      buckets,
      periodUdhaar,
      periodPayment,
      maxVal,
      hasData: maxVal > 0,
    };
  }, [parties, transactions, chartRange]);

  const focusedBucket = useMemo(() => {
    if (!chartData.buckets.length) return null;
    if (activeBucketKey) {
      const found = chartData.buckets.find((b) => b.key === activeBucketKey);
      if (found) return found;
    }
    return chartData.buckets[chartData.buckets.length - 1];
  }, [chartData.buckets, activeBucketKey]);

  // Recent 8 transactions sorted newest first
  const recentTransactions = useMemo(() => {
    return transactions
      .slice()
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return (b.ts || 0) - (a.ts || 0);
      })
      .slice(0, 8);
  }, [transactions]);

  // Filtered Party Wise Summary (top 8)
  const visiblePartyStats = useMemo(() => {
    const base =
      partyFilter === 'due'
        ? summary.partyStats.filter((x) => x.due > 0)
        : summary.partyStats;
    return base.slice(0, 8);
  }, [summary.partyStats, partyFilter]);

  // Upcoming scheduled reminders (active & enabled, sorted soonest first)
  const upcomingReminders = useMemo(() => {
    const activeIds = new Set(parties.map((p) => p.id));
    return schedules
      .filter((r) => r.state === 'scheduled' && r.enabled && activeIds.has(r.pid))
      .slice()
      .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())
      .slice(0, 5);
  }, [schedules, parties]);

  const nowMs = Date.now();
  const greetingName = user?.displayName?.split(' ')[0] || 'R.LAND';

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[22px] sm:text-[26px] font-extrabold tracking-tight text-balance">
            Dashboard
          </h1>
          <p className="text-[var(--rl-mut)] mt-0.5 text-sm">
            डैशबोर्ड · Welcome back, {greetingName} · Live ledger overview
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onOpenMoney('give')}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-[10px] bg-[#10243A] hover:bg-[#1A3552] dark:bg-[#F2C230] dark:hover:bg-[#E0B020] text-white dark:text-[#10243A] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowUpRight className="w-4 h-4" />
            Give Udhaar
          </button>
          <button
            type="button"
            onClick={() => onOpenMoney('receive')}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] text-[var(--rl-ink)] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowDownLeft className="w-4 h-4 text-[var(--rl-ok)]" />
            Receive Payment
          </button>
        </div>
      </div>

      {/* 4 Top Summary KPI Cards */}
      <section aria-label="Ledger summary" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* 1. Total Udhaar */}
        <div className="rl-card p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[var(--rl-mut)]">Total Udhaar</p>
              <p className="text-[11px] text-[var(--rl-mut)]">कुल उधार</p>
            </div>
            <div className="w-10 h-10 rounded-[10px] bg-[#10243A]/10 dark:bg-[#8FB3D9]/15 text-[#10243A] dark:text-[#8FB3D9] grid place-items-center shrink-0">
              <IndianRupee className="w-5 h-5" />
            </div>
          </div>
          <div>
            <div className="text-2xl font-extrabold tracking-tight tabular-nums text-[var(--rl-ink)]">
              {inr2(summary.totalUdhaar)}
            </div>
            <p className="text-xs text-[var(--rl-mut)] mt-1 tabular-nums">
              {summary.udhaarTxCount > 0 || summary.openingTotal > 0 ? (
                <>
                  {summary.udhaarTxCount} {summary.udhaarTxCount === 1 ? 'entry' : 'entries'}
                  {summary.openingTotal > 0 && ` · incl. ${inr2(summary.openingTotal)} opening`}
                </>
              ) : (
                'No udhaar recorded yet'
              )}
            </p>
          </div>
        </div>

        {/* 2. Total Payment Received */}
        <div className="rl-card p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[var(--rl-mut)]">Total Payment Received</p>
              <p className="text-[11px] text-[var(--rl-mut)]">कुल प्राप्त भुगतान</p>
            </div>
            <div className="w-10 h-10 rounded-[10px] bg-[var(--rl-okb)] text-[var(--rl-ok)] grid place-items-center shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
          </div>
          <div>
            <div className="text-2xl font-extrabold tracking-tight tabular-nums text-[var(--rl-ok)]">
              {inr2(summary.totalReceived)}
            </div>
            <p className="text-xs text-[var(--rl-mut)] mt-1 tabular-nums">
              {summary.receivedCount > 0 ? (
                <>
                  {summary.receivedCount} {summary.receivedCount === 1 ? 'receipt' : 'receipts'}
                  {summary.totalUdhaar > 0 && ` · ${summary.collectionPct}% collected`}
                </>
              ) : (
                'No payments received yet'
              )}
            </p>
          </div>
        </div>

        {/* 3. Current Due */}
        <div className="rl-card p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[var(--rl-mut)]">Current Due</p>
              <p className="text-[11px] text-[var(--rl-mut)]">वर्तमान बकाया</p>
            </div>
            <div className="w-10 h-10 rounded-[10px] bg-[var(--rl-wnb)] text-[var(--rl-wn)] grid place-items-center shrink-0">
              <ArrowUpRight className="w-5 h-5" />
            </div>
          </div>
          <div>
            <div
              className={`text-2xl font-extrabold tracking-tight tabular-nums ${
                summary.currentDue > 0 ? 'text-[var(--rl-wn)]' : 'text-[var(--rl-ok)]'
              }`}
            >
              {inr2(summary.currentDue)}
            </div>
            <p className="text-xs text-[var(--rl-mut)] mt-1 tabular-nums">
              {summary.partiesWithDue > 0
                ? `${summary.partiesWithDue} ${summary.partiesWithDue === 1 ? 'party' : 'parties'} with balance due`
                : summary.totalParties > 0
                  ? 'All active accounts settled'
                  : 'No pending dues'}
            </p>
          </div>
        </div>

        {/* 4. Total Parties */}
        <div className="rl-card p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[var(--rl-mut)]">Total Parties</p>
              <p className="text-[11px] text-[var(--rl-mut)]">कुल पार्टियाँ</p>
            </div>
            <div className="w-10 h-10 rounded-[10px] bg-[#F2C230]/20 text-[#9A6414] dark:text-[#F2C230] grid place-items-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
          </div>
          <div>
            <div className="text-2xl font-extrabold tracking-tight tabular-nums text-[var(--rl-ink)]">
              {summary.totalParties}
            </div>
            <p className="text-xs text-[var(--rl-mut)] mt-1 tabular-nums">
              {summary.totalParties > 0 ? (
                <>
                  {summary.businessCount} business · {summary.individualCount} individual
                  {removedParties.length > 0 && ` · ${removedParties.length} archived`}
                </>
              ) : (
                'Add your first party to begin'
              )}
            </p>
          </div>
        </div>
      </section>

      {/* Row 1: Business Overview Chart (8 cols) + Quick Actions & Upcoming Reminders (4 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Business Overview Chart */}
        <section
          id="business-overview-analytics"
          className="rl-card p-5 xl:col-span-8 flex flex-col gap-4 scroll-mt-20"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[var(--rl-ink)]">
                Business Overview{' '}
                <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
                  व्यापार विवरण
                </small>
              </h2>
              <p className="text-xs text-[var(--rl-mut)] mt-0.5">
                Udhaar given vs. payments received from your live ledger
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="tablist"
                aria-label="Chart timeframe"
                className="inline-flex items-center p-1 rounded-[10px] bg-[var(--rl-soft)]"
              >
                {(
                  [
                    ['30d', '30 Days'],
                    ['6m', '6 Months'],
                    ['12m', '12 Months'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={chartRange === id}
                    onClick={() => {
                      setChartRange(id);
                      setActiveBucketKey(null);
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-[8px] transition-colors cursor-pointer whitespace-nowrap ${
                      chartRange === id
                        ? 'bg-[var(--rl-card)] text-[var(--rl-ink)] shadow-xs'
                        : 'text-[var(--rl-mut)] hover:text-[var(--rl-ink)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('backup')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] text-xs font-semibold text-[var(--rl-ink)] cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
            </div>
          </div>

          {/* Period Totals & Legend */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--rl-line)] text-xs">
            <div className="flex flex-wrap items-center gap-5 tabular-nums">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-[3px] bg-[#24415D] dark:bg-[#8FB3D9] inline-block" />
                <span className="text-[var(--rl-mut)]">Udhaar:</span>
                <strong className="text-[var(--rl-ink)] font-bold">
                  {inr2(chartData.periodUdhaar)}
                </strong>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-[3px] bg-[#1E7F5C] dark:bg-[#5FD0A0] inline-block" />
                <span className="text-[var(--rl-mut)]">Received:</span>
                <strong className="text-[var(--rl-ok)] font-bold">
                  {inr2(chartData.periodPayment)}
                </strong>
              </div>
              <div className="text-[var(--rl-mut)]">
                Net:{' '}
                <strong className="text-[var(--rl-ink)] font-bold">
                  {inr2(round2(chartData.periodUdhaar - chartData.periodPayment))}
                </strong>
              </div>
            </div>

            {chartData.hasData && focusedBucket && (
              <div className="text-[var(--rl-mut)] tabular-nums">
                <span className="font-semibold text-[var(--rl-ink)]">{focusedBucket.fullLabel}</span>
                {' · '}Udhaar {inr2(focusedBucket.udhaar)} · Received {inr2(focusedBucket.payment)}
              </div>
            )}
          </div>

          {!chartData.hasData ? (
            <div className="py-12 px-4 text-center flex flex-col items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-[var(--rl-soft)] text-[var(--rl-mut)] grid place-items-center">
                <IndianRupee className="w-6 h-6" />
              </div>
              <div>
                <p className="font-bold text-sm text-[var(--rl-ink)]">
                  No ledger activity in this period yet
                </p>
                <p className="text-xs text-[var(--rl-mut)] mt-1 max-w-[380px]">
                  Once you add a party with an opening balance or record Udhaar and Payment entries,
                  your real business trend will appear here automatically.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                {parties.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => onNavigate('add-party')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-[10px] bg-[#10243A] hover:bg-[#1A3552] dark:bg-[#F2C230] dark:text-[#10243A] text-white font-semibold text-xs cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                    Add First Party
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenMoney('give')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-[10px] bg-[#10243A] hover:bg-[#1A3552] dark:bg-[#F2C230] dark:text-[#10243A] text-white font-semibold text-xs cursor-pointer"
                  >
                    <ArrowUpRight className="w-4 h-4" />
                    Record First Entry
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <svg
                viewBox="0 0 680 260"
                className="w-full min-w-[440px] h-[240px] sm:h-[260px] select-none"
                role="img"
                aria-label="Business Overview grouped bar chart showing Udhaar given versus payments received"
              >
                {/* Horizontal gridlines and Y-axis ticks */}
                {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                  const y = 216 - ratio * 188;
                  const val = chartData.maxVal * ratio;
                  return (
                    <g key={ratio}>
                      <line
                        x1="60"
                        y1={y}
                        x2="664"
                        y2={y}
                        stroke="var(--rl-line)"
                        strokeDasharray={ratio === 0 ? undefined : '3 4'}
                        strokeWidth="1"
                      />
                      <text
                        x="52"
                        y={y + 4}
                        textAnchor="end"
                        fill="var(--rl-mut)"
                        fontSize="11"
                        className="tabular-nums"
                      >
                        {compactInr(val)}
                      </text>
                    </g>
                  );
                })}

                {/* Grouped bars */}
                {chartData.buckets.map((bucket, idx) => {
                  const count = chartData.buckets.length;
                  const plotWidth = 604;
                  const slotW = plotWidth / count;
                  const xCenter = 60 + idx * slotW + slotW / 2;
                  const barW = Math.min(22, Math.max(8, slotW * 0.26));
                  const gap = Math.min(6, Math.max(3, slotW * 0.06));
                  const udhaarH =
                    chartData.maxVal > 0 ? Math.max(bucket.udhaar > 0 ? 4 : 0, (bucket.udhaar / chartData.maxVal) * 188) : 0;
                  const payH =
                    chartData.maxVal > 0 ? Math.max(bucket.payment > 0 ? 4 : 0, (bucket.payment / chartData.maxVal) * 188) : 0;
                  const isFocused = focusedBucket?.key === bucket.key;

                  return (
                    <g
                      key={bucket.key}
                      onMouseEnter={() => setActiveBucketKey(bucket.key)}
                      onClick={() => setActiveBucketKey(bucket.key)}
                      className="cursor-pointer"
                    >
                      {/* Invisible hit target + subtle focus highlight */}
                      <rect
                        x={60 + idx * slotW + 2}
                        y="20"
                        width={slotW - 4}
                        height="200"
                        rx="8"
                        fill={isFocused ? 'var(--rl-soft)' : 'transparent'}
                        opacity={isFocused ? 0.65 : 0}
                      />

                      {/* Udhaar bar */}
                      <rect
                        x={xCenter - barW - gap / 2}
                        y={216 - udhaarH}
                        width={barW}
                        height={udhaarH}
                        rx="4"
                        className="fill-[#24415D] dark:fill-[#8FB3D9] transition-opacity duration-150"
                        opacity={isFocused ? 1 : 0.85}
                      />

                      {/* Payment bar */}
                      <rect
                        x={xCenter + gap / 2}
                        y={216 - payH}
                        width={barW}
                        height={payH}
                        rx="4"
                        className="fill-[#1E7F5C] dark:fill-[#5FD0A0] transition-opacity duration-150"
                        opacity={isFocused ? 1 : 0.85}
                      />

                      {/* Gold accent underline under focused bucket label */}
                      {isFocused && (
                        <rect
                          x={xCenter - 14}
                          y="247"
                          width="28"
                          height="3"
                          rx="1.5"
                          fill="#F2B705"
                        />
                      )}

                      <text
                        x={xCenter}
                        y="238"
                        textAnchor="middle"
                        fill={isFocused ? 'var(--rl-ink)' : 'var(--rl-mut)'}
                        fontSize="11"
                        fontWeight={isFocused ? 700 : 500}
                      >
                        {bucket.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </section>

        {/* Right Column: Quick Actions + Upcoming Reminders */}
        <div className="xl:col-span-4 flex flex-col gap-5">
          {/* Quick Actions */}
          <section className="rl-card p-5">
            <div className="mb-3.5">
              <h2 className="text-base font-bold text-[var(--rl-ink)]">
                Quick Actions{' '}
                <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
                  त्वरित कार्य
                </small>
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onOpenMoney('give')}
                className="flex flex-col items-start gap-2 p-3.5 min-h-[76px] rounded-[12px] bg-[#10243A] hover:bg-[#1A3552] text-white text-left transition-colors cursor-pointer"
              >
                <span className="w-8 h-8 rounded-[8px] bg-[#F2C230]/20 text-[#F2C230] grid place-items-center">
                  <ArrowUpRight className="w-4 h-4" />
                </span>
                <span>
                  <strong className="block text-xs font-bold leading-tight">Give Udhaar</strong>
                  <small className="block text-[11px] text-[#B7C6D6]">उधार दें</small>
                </span>
              </button>

              <button
                type="button"
                onClick={() => onOpenMoney('receive')}
                className="flex flex-col items-start gap-2 p-3.5 min-h-[76px] rounded-[12px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] text-[var(--rl-ink)] text-left transition-colors cursor-pointer"
              >
                <span className="w-8 h-8 rounded-[8px] bg-[var(--rl-okb)] text-[var(--rl-ok)] grid place-items-center">
                  <ArrowDownLeft className="w-4 h-4" />
                </span>
                <span>
                  <strong className="block text-xs font-bold leading-tight">Receive Payment</strong>
                  <small className="block text-[11px] text-[var(--rl-mut)]">पैसे लें</small>
                </span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('add-party')}
                className="flex flex-col items-start gap-2 p-3.5 min-h-[76px] rounded-[12px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] text-[var(--rl-ink)] text-left transition-colors cursor-pointer"
              >
                <span className="w-8 h-8 rounded-[8px] bg-[#F2C230]/20 text-[#9A6414] dark:text-[#F2C230] grid place-items-center">
                  <UserPlus className="w-4 h-4" />
                </span>
                <span>
                  <strong className="block text-xs font-bold leading-tight">Add Party</strong>
                  <small className="block text-[11px] text-[var(--rl-mut)]">नई पार्टी</small>
                </span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('reminders', { reminderTab: 'contacts' })}
                className="flex flex-col items-start gap-2 p-3.5 min-h-[76px] rounded-[12px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] text-[var(--rl-ink)] text-left transition-colors cursor-pointer"
              >
                <span className="w-8 h-8 rounded-[8px] bg-[var(--rl-okb)] text-[var(--rl-ok)] grid place-items-center">
                  <MessageCircle className="w-4 h-4" />
                </span>
                <span>
                  <strong className="block text-xs font-bold leading-tight">WhatsApp Share</strong>
                  <small className="block text-[11px] text-[var(--rl-mut)]">रिमाइंडर भेजें</small>
                </span>
              </button>
            </div>
          </section>

          {/* Upcoming Reminders */}
          <section className="rl-card p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[var(--rl-ink)]">
                  Upcoming Reminders{' '}
                  <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
                    रिमाइंडर
                  </small>
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('reminders', { reminderTab: 'schedule' })}
                className="text-xs font-semibold text-[var(--rl-acc)] hover:underline cursor-pointer whitespace-nowrap"
              >
                Manage
              </button>
            </div>

            {upcomingReminders.length === 0 ? (
              <div className="py-5 text-center space-y-2.5">
                <div className="w-10 h-10 rounded-xl bg-[var(--rl-soft)] text-[var(--rl-mut)] grid place-items-center mx-auto">
                  <CalendarClock className="w-5 h-5" />
                </div>
                <div className="text-xs text-[var(--rl-mut)]">
                  <p className="font-semibold text-[var(--rl-ink)]">No scheduled reminders</p>
                  <p className="mt-0.5">
                    {summary.partiesWithDue > 0
                      ? `${summary.partiesWithDue} ${summary.partiesWithDue === 1 ? 'party has' : 'parties have'} pending dues — schedule a reminder or share on WhatsApp.`
                      : 'Schedule automatic balance reminders for parties with pending dues.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('reminders', { reminderTab: 'schedule' })}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] text-xs font-semibold text-[var(--rl-ink)] cursor-pointer"
                >
                  <Bell className="w-3.5 h-3.5" />
                  Schedule Reminder
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[var(--rl-line)]">
                {upcomingReminders.map((r) => {
                  const p = partyById.get(r.pid);
                  if (!p) return null;
                  const due = computeBalance(p, transactions);
                  const isOverdue = new Date(r.at).getTime() <= nowMs;
                  const recipientCount = r.cids.filter((id) =>
                    contacts.some((c) => c.id === id),
                  ).length;

                  return (
                    <div key={r.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onSelectPartyDetail(p.id)}
                          className="font-semibold text-sm text-[var(--rl-ink)] hover:underline truncate block text-left cursor-pointer"
                        >
                          {nameOf(p)}
                        </button>
                        <div className="text-xs text-[var(--rl-mut)] mt-0.5 tabular-nums">
                          {formatDateTime(r.at)}
                          {isOverdue && (
                            <span className="text-[var(--rl-wn)] font-semibold"> · Due now</span>
                          )}
                          {recipientCount > 0 && ` · ${recipientCount} recipient${recipientCount === 1 ? '' : 's'}`}
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className="text-sm font-bold text-[var(--rl-wn)]">{inr2(due)}</div>
                        <button
                          type="button"
                          onClick={() => onNavigate('reminders', { reminderTab: 'schedule' })}
                          className="text-[11px] font-semibold text-[var(--rl-acc)] hover:underline cursor-pointer"
                        >
                          Open
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Row 2: Recent Transactions (7 cols) + Party Wise Summary (5 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Recent Transactions */}
        <section className="rl-card p-5 xl:col-span-7 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[var(--rl-ink)]">
                Recent Transactions{' '}
                <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
                  हाल के लेन-देन
                </small>
              </h2>
              <p className="text-xs text-[var(--rl-mut)] mt-0.5">
                Latest Udhaar and Payment entries across your ledger
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('loan-history')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--rl-acc)] hover:underline cursor-pointer whitespace-nowrap"
            >
              View All
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentTransactions.length === 0 ? (
            <div className="py-10 text-center space-y-2.5">
              <div className="w-11 h-11 rounded-xl bg-[var(--rl-soft)] text-[var(--rl-mut)] grid place-items-center mx-auto">
                <FileText className="w-5 h-5" />
              </div>
              <p className="font-bold text-sm text-[var(--rl-ink)]">No transactions recorded yet</p>
              <p className="text-xs text-[var(--rl-mut)]">
                Record your first Udhaar given or Payment received to see live ledger entries here.
              </p>
              <button
                type="button"
                onClick={() => onOpenMoney('give')}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] text-xs font-semibold text-[var(--rl-ink)] cursor-pointer"
              >
                <ArrowUpRight className="w-4 h-4" />
                Record Entry
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto -mx-5 px-5">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[var(--rl-line)] text-left text-xs text-[var(--rl-mut)]">
                    <th className="pb-2.5 pr-3 font-semibold">Date &amp; Ref</th>
                    <th className="pb-2.5 pr-3 font-semibold">Party</th>
                    <th className="pb-2.5 pr-3 font-semibold">Type</th>
                    <th className="pb-2.5 pr-3 font-semibold text-right">Amount</th>
                    <th className="pb-2.5 font-semibold text-right">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--rl-line)]">
                  {recentTransactions.map((t) => {
                    const p = partyById.get(t.pid);
                    const isPayment = t.kind === 'payment';
                    const refNo = refOf(t, transactions);
                    return (
                      <tr
                        key={t.id}
                        className="hover:bg-[var(--rl-soft)]/50 transition-colors"
                      >
                        <td className="py-3 pr-3 whitespace-nowrap tabular-nums">
                          <div className="font-semibold text-[var(--rl-ink)] text-xs sm:text-sm">
                            {formatDate(parseIsoDate(t.date))}
                          </div>
                          <div className="text-[11px] text-[var(--rl-mut)]">{refNo}</div>
                        </td>
                        <td className="py-3 pr-3 min-w-[130px]">
                          {p ? (
                            <button
                              type="button"
                              onClick={() => onSelectPartyDetail(p.id)}
                              className="font-semibold text-[var(--rl-ink)] hover:underline text-left truncate max-w-[180px] block cursor-pointer"
                            >
                              {nameOf(p)}
                            </button>
                          ) : (
                            <span className="text-[var(--rl-mut)]">Party</span>
                          )}
                          {t.note && (
                            <div className="text-[11px] text-[var(--rl-mut)] truncate max-w-[180px]">
                              {t.note}
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-3 whitespace-nowrap text-xs">
                          <span
                            className={`font-semibold ${
                              isPayment ? 'text-[var(--rl-ok)]' : 'text-[var(--rl-wn)]'
                            }`}
                          >
                            {isPayment ? 'Received' : 'Udhaar'}
                          </span>
                          {t.mode && (
                            <span className="text-[var(--rl-mut)]"> · {t.mode}</span>
                          )}
                        </td>
                        <td
                          className={`py-3 pr-3 text-right font-bold whitespace-nowrap tabular-nums ${
                            isPayment ? 'text-[var(--rl-ok)]' : 'text-[var(--rl-ink)]'
                          }`}
                        >
                          {isPayment ? '+' : ''}
                          {inr2(t.amount)}
                        </td>
                        <td className="py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onOpenReceipt(t.id)}
                            className="px-2.5 py-1.5 rounded-[8px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] text-xs font-semibold text-[var(--rl-ink)] cursor-pointer"
                          >
                            View
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Party Wise Summary */}
        <section className="rl-card p-5 xl:col-span-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[var(--rl-ink)]">
                Party Wise Summary{' '}
                <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
                  पार्टी-वार सारांश
                </small>
              </h2>
              <p className="text-xs text-[var(--rl-mut)] mt-0.5">
                Highest pending balances first · tap any party for ledger
              </p>
            </div>

            {parties.length > 0 && (
              <div className="inline-flex items-center p-1 rounded-[10px] bg-[var(--rl-soft)]">
                <button
                  type="button"
                  onClick={() => setPartyFilter('due')}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-[8px] transition-colors cursor-pointer whitespace-nowrap ${
                    partyFilter === 'due'
                      ? 'bg-[var(--rl-card)] text-[var(--rl-ink)] shadow-xs'
                      : 'text-[var(--rl-mut)] hover:text-[var(--rl-ink)]'
                  }`}
                >
                  Due ({summary.partiesWithDue})
                </button>
                <button
                  type="button"
                  onClick={() => setPartyFilter('all')}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-[8px] transition-colors cursor-pointer whitespace-nowrap ${
                    partyFilter === 'all'
                      ? 'bg-[var(--rl-card)] text-[var(--rl-ink)] shadow-xs'
                      : 'text-[var(--rl-mut)] hover:text-[var(--rl-ink)]'
                  }`}
                >
                  All ({parties.length})
                </button>
              </div>
            )}
          </div>

          {parties.length === 0 ? (
            <div className="py-10 text-center space-y-2.5">
              <div className="w-11 h-11 rounded-xl bg-[var(--rl-soft)] text-[var(--rl-mut)] grid place-items-center mx-auto">
                <Users className="w-5 h-5" />
              </div>
              <p className="font-bold text-sm text-[var(--rl-ink)]">No parties added yet</p>
              <p className="text-xs text-[var(--rl-mut)]">
                Add customers or business parties to track individual Udhaar and payments.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('add-party')}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] text-xs font-semibold text-[var(--rl-ink)] cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                Add First Party
              </button>
            </div>
          ) : visiblePartyStats.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <p className="font-bold text-sm text-[var(--rl-ok)]">All parties are settled</p>
              <p className="text-xs text-[var(--rl-mut)]">
                No active party currently has an unpaid balance.
              </p>
              <button
                type="button"
                onClick={() => setPartyFilter('all')}
                className="text-xs font-semibold text-[var(--rl-acc)] hover:underline cursor-pointer"
              >
                Show all {parties.length} parties
              </button>
            </div>
          ) : (
            <>
              <div className="divide-y divide-[var(--rl-line)]">
                {visiblePartyStats.map(({ party, udhaar, received, due }) => {
                  const display = nameOf(party);
                  return (
                    <button
                      key={party.id}
                      type="button"
                      onClick={() => onSelectPartyDetail(party.id)}
                      className="w-full py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-left hover:bg-[var(--rl-soft)]/50 -mx-2 px-2 rounded-[10px] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-[#10243A] dark:bg-[#24415D] text-[#F2C230] font-bold text-xs grid place-items-center shrink-0">
                          {initialsOf(display)}
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-[var(--rl-ink)] truncate">
                            {display}
                          </div>
                          <div className="text-[11.5px] text-[var(--rl-mut)] truncate tabular-nums">
                            +91 {formatMobile(party.mobile)} · Udhaar {inr2(udhaar)} · Recd{' '}
                            {inr2(received)}
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div
                          className={`text-sm font-bold ${
                            due > 0 ? 'text-[var(--rl-wn)]' : 'text-[var(--rl-ok)]'
                          }`}
                        >
                          {due > 0 ? inr2(due) : 'Settled'}
                        </div>
                        <div className="text-[11px] text-[var(--rl-mut)]">
                          {due > 0 ? 'Balance due' : '₹0 due'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-[var(--rl-line)] flex items-center justify-between text-xs">
                <span className="text-[var(--rl-mut)] tabular-nums">
                  Showing {visiblePartyStats.length} of{' '}
                  {partyFilter === 'due' ? summary.partiesWithDue : parties.length}
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('manage-parties')}
                  className="inline-flex items-center gap-1 font-semibold text-[var(--rl-acc)] hover:underline cursor-pointer"
                >
                  Manage Parties
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
};
