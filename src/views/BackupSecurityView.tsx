import React, { useRef, useState } from 'react';
import { Download, FileSpreadsheet, ShieldCheck, Upload } from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import {
  buildBackupPayload,
  computeBalance,
  computeLedger,
  formatDateTime,
  formatMobile,
  nameOf,
  normalizeImportData,
  partyTypeLabel,
  round2,
  toCsv,
  todayIso,
  type ParsedImportBundle,
} from '../utils/ledger';
import { downloadBlob } from '../utils/receiptPdf';

export const BackupSecurityView: React.FC = () => {
  const {
    user,
    parties,
    removedParties,
    transactions,
    contacts,
    schedules,
    messages,
    settings,
    recordBackupMeta,
    importBundle,
    showToast,
  } = useLedger();

  const [busy, setBusy] = useState(false);
  const [parsedRestore, setParsedRestore] = useState<{
    filename: string;
    bundle: ParsedImportBundle;
  } | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [restoreError, setRestoreError] = useState('');
  const [restoreSuccess, setRestoreSuccess] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const lastJson = settings.lastJsonBackup;
  const lastCsv = settings.lastCsvExport;
  const daysAgo = lastJson
    ? Math.max(0, Math.floor((Date.now() - new Date(lastJson).getTime()) / 864e5))
    : null;

  const handleDownloadJson = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const payload = buildBackupPayload(
        parties,
        removedParties,
        transactions,
        contacts,
        messages,
        schedules,
        settings,
      );
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      downloadBlob(`R-LAND-Backup-${todayIso()}.json`, blob);
      await recordBackupMeta('json', {
        parties: parties.length,
        txns: transactions.length,
      });
      showToast('बैकअप सेव हो गया।');
    } catch (err) {
      console.error('Failed to export JSON backup:', err);
      showToast('बैकअप डाउनलोड या लॉग करने में समस्या आई। कृपया फिर प्रयास करें।');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadCsv = async (kind: 'parties' | 'txns') => {
    if (busy) return;
    setBusy(true);
    try {
      const all = [
        ...parties.map((p) => [p, 'Active'] as const),
        ...removedParties.map((p) => [p, 'Removed'] as const),
      ].sort((a, b) => nameOf(a[0]).localeCompare(nameOf(b[0])));

      let csvText = '';
      let filename = '';

      if (kind === 'parties') {
        filename = `R-LAND-Parties-${todayIso()}.csv`;
        csvText = toCsv(
          [
            'Party ID',
            'Type',
            'Name / Contact Person',
            'Business / Firm',
            'Mobile (+91)',
            'Email',
            'GSTIN',
            'Address',
            'Opening Balance',
            'Total Udhaar',
            'Total Received',
            'Balance Due',
            'Transactions',
            'Added On',
            'Status',
            'Removed On',
          ],
          all.map(([p, st]) => {
            const rows = computeLedger(p, transactions);
            let u = 0;
            let v = 0;
            rows.forEach((x) => {
              if (x.k === 'payment') v += x.a;
              else u += x.a;
            });
            return [
              p.id,
              partyTypeLabel(p),
              p.name,
              p.type === 'business' ? p.firm : '',
              formatMobile(p.mobile),
              p.email || '',
              p.gstin || '',
              p.address || '',
              Number(p.balance) || 0,
              round2(u),
              round2(v),
              computeBalance(p, transactions),
              transactions.filter((t) => t.pid === p.id).length,
              p.added ? p.added.slice(0, 10) : '',
              st,
              p.removedAt ? p.removedAt.slice(0, 10) : '',
            ];
          }),
        );
      } else {
        filename = `R-LAND-Transactions-${todayIso()}.csv`;
        const rows: unknown[][] = [];
        all.forEach(([p, st]) => {
          computeLedger(p, transactions).forEach((r) => {
            rows.push([
              r.d,
              r.k === 'open' ? '' : r.no || '',
              nameOf(p),
              formatMobile(p.mobile),
              r.k === 'open'
                ? 'Opening balance'
                : r.k === 'udhaar'
                  ? 'Udhaar given'
                  : 'Money received',
              r.k === 'payment' ? '' : r.a,
              r.k === 'payment' ? r.a : '',
              r.bal,
              r.mode || '',
              r.n || '',
              st,
            ]);
          });
        });
        csvText = toCsv(
          [
            'Date',
            'Reference No',
            'Party',
            'Mobile (+91)',
            'Type',
            'Udhaar Amount',
            'Received Amount',
            'Balance After',
            'Payment Mode',
            'Note',
            'Party Status',
          ],
          rows,
        );
      }

      downloadBlob(filename, new Blob([csvText], { type: 'text/csv;charset=utf-8' }));
      await recordBackupMeta('csv');
      showToast('Export सेव हो गया।');
    } catch (err) {
      console.error('Failed to export CSV:', err);
      showToast('CSV export में समस्या आई। कृपया फिर प्रयास करें।');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setRestoreError('');
    setRestoreSuccess('');
    setParsedRestore(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setRestoreError('Backup file is too large (maximum 10 MB allowed).');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    try {
      const text = await file.text();
      const json = JSON.parse(text) as Record<string, unknown>;
      const bundle = normalizeImportData(json);
      const total =
        bundle.parties.length +
        bundle.transactions.length +
        bundle.contacts.length +
        bundle.schedules.length +
        bundle.messages.length;
      if (total === 0) {
        setRestoreError('No valid R.LAND records were found inside this JSON file.');
        return;
      }
      setParsedRestore({ filename: file.name, bundle });
    } catch {
      setRestoreError('Could not read this file. Please choose a valid R.LAND JSON backup file.');
    }
  };

  const handleRunRestore = async () => {
    if (!parsedRestore || busy) return;
    setBusy(true);
    setRestoreError('');
    try {
      const res = await importBundle(parsedRestore.bundle, restoreMode, false);
      setRestoreSuccess(
        `Restore complete (${restoreMode === 'replace' ? 'Replaced all records' : 'Merged new records'}): ${res.parties} parties, ${res.transactions} transactions, ${res.contacts} contacts synced to your cloud account.`,
      );
      setParsedRestore(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      showToast('बैकअप सफलतापूर्वक रिस्टोर हो गया।');
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : 'Restore failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-[22px] sm:text-[26px] font-extrabold tracking-tight">
          Backup &amp; Security
        </h1>
        <p className="text-[var(--rl-mut)] mt-0.5">
          बैकअप और सुरक्षा · अपना डेटा सुरक्षित रखें
        </p>
      </div>

      <div className="flex flex-col gap-4 max-w-[760px]">
        {/* Last Backup Date */}
        <section className="rl-card p-4 sm:p-5">
          <h2 className="text-base font-bold mb-3">
            Last Backup Date{' '}
            <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
              आख़िरी बैकअप
            </small>
          </h2>
          {lastJson ? (
            <>
              <p className="text-xl font-extrabold tabular-nums">{formatDateTime(lastJson)}</p>
              <p className="text-xs text-[var(--rl-mut)] mt-1 tabular-nums">
                {daysAgo === 0 ? 'आज' : `${daysAgo} दिन पहले`} · {settings.lastJsonParties}{' '}
                parties, {settings.lastJsonTxns} transactions
              </p>
              {daysAgo !== null && daysAgo >= 7 && (
                <div className="mt-3 px-3.5 py-2.5 rounded-[10px] text-sm font-semibold bg-[var(--rl-wnb)] text-[var(--rl-wn)]">
                  बैकअप लिए 7 दिन से ज़्यादा हो गए हैं — नया बैकअप लें।
                </div>
              )}
            </>
          ) : (
            <>
              <p className="font-bold">अभी तक कोई बैकअप नहीं लिया गया।</p>
              <p className="text-xs text-[var(--rl-mut)] mt-1">
                नीचे “Download Full Backup” दबाकर पहला ऑफ़लाइन बैकअप लें।
              </p>
            </>
          )}
          {lastCsv && (
            <p className="text-xs text-[var(--rl-mut)] mt-2.5 tabular-nums">
              आख़िरी Excel/CSV export: {formatDateTime(lastCsv)}
            </p>
          )}
        </section>

        {/* Full Backup JSON */}
        <section className="rl-card p-4 sm:p-5 flex flex-col gap-4">
          <h2 className="text-base font-bold">
            Full Backup{' '}
            <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
              पूरा बैकअप (JSON)
            </small>
          </h2>
          <p className="text-xs text-[var(--rl-mut)]">
            सभी पार्टियाँ (हटाई गई भी), लेन-देन, रसीदों का हिसाब, रिमाइंडर संपर्क, इतिहास और
            शेड्यूल — एक JSON फ़ाइल में।
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5 tabular-nums">
            <div>
              <span className="block text-xs text-[var(--rl-mut)]">Parties</span>
              <strong className="font-semibold">{parties.length}</strong>
            </div>
            <div>
              <span className="block text-xs text-[var(--rl-mut)]">Removed parties</span>
              <strong className="font-semibold">{removedParties.length}</strong>
            </div>
            <div>
              <span className="block text-xs text-[var(--rl-mut)]">Transactions</span>
              <strong className="font-semibold">{transactions.length}</strong>
            </div>
            <div>
              <span className="block text-xs text-[var(--rl-mut)]">Contacts</span>
              <strong className="font-semibold">{contacts.length}</strong>
            </div>
            <div>
              <span className="block text-xs text-[var(--rl-mut)]">Reminder messages</span>
              <strong className="font-semibold">{messages.length}</strong>
            </div>
            <div>
              <span className="block text-xs text-[var(--rl-mut)]">Schedules</span>
              <strong className="font-semibold">{schedules.length}</strong>
            </div>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDownloadJson()}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-[10px] bg-[var(--rl-steel)] hover:bg-[var(--rl-navy)] disabled:opacity-60 text-white font-semibold text-sm cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Download Full Backup
            </button>
          </div>
        </section>

        {/* Restore Backup JSON */}
        <section className="rl-card p-4 sm:p-5 flex flex-col gap-4">
          <h2 className="text-base font-bold">
            Restore from Backup{' '}
            <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
              बैकअप रिस्टोर करें (JSON)
            </small>
          </h2>
          <p className="text-xs text-[var(--rl-mut)]">
            Import an existing R.LAND JSON backup file (including backups exported from the original
            offline HTML app) directly into your cloud account.
          </p>

          {restoreError && (
            <div
              role="alert"
              className="px-3.5 py-3 rounded-[10px] text-sm font-semibold bg-[var(--rl-erb)] text-[var(--rl-er)]"
            >
              {restoreError}
            </div>
          )}
          {restoreSuccess && (
            <div
              role="status"
              className="px-3.5 py-3 rounded-[10px] text-sm font-semibold bg-[var(--rl-okb)] text-[var(--rl-ok)]"
            >
              {restoreSuccess}
            </div>
          )}

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleSelectBackupFile(e)}
              className="block w-full text-sm text-[var(--rl-mut)] file:mr-3 file:py-2 file:px-4 file:rounded-[10px] file:border file:border-[var(--rl-line)] file:bg-[var(--rl-soft)] file:text-[var(--rl-ink)] file:font-semibold file:cursor-pointer"
            />
          </div>

          {parsedRestore && (
            <div className="p-4 rounded-[10px] bg-[var(--rl-soft)] flex flex-col gap-3">
              <div className="text-sm">
                <strong>Ready to import:</strong> {parsedRestore.filename}
                <div className="text-xs text-[var(--rl-mut)] mt-0.5 tabular-nums">
                  {parsedRestore.bundle.parties.length} parties ·{' '}
                  {parsedRestore.bundle.transactions.length} transactions ·{' '}
                  {parsedRestore.bundle.contacts.length} contacts ·{' '}
                  {parsedRestore.bundle.schedules.length} schedules ·{' '}
                  {parsedRestore.bundle.messages.length} messages
                </div>
              </div>

              <div className="flex flex-wrap gap-4 text-sm">
                <label className="flex items-center gap-2 cursor-pointer font-semibold">
                  <input
                    type="radio"
                    name="restoreMode"
                    checked={restoreMode === 'merge'}
                    onChange={() => setRestoreMode('merge')}
                    className="accent-[var(--rl-steel)]"
                  />
                  Merge (keep existing + add missing)
                </label>
                <label className="flex items-center gap-2 cursor-pointer font-semibold text-[var(--rl-er)]">
                  <input
                    type="radio"
                    name="restoreMode"
                    checked={restoreMode === 'replace'}
                    onChange={() => setRestoreMode('replace')}
                    className="accent-[var(--rl-er)]"
                  />
                  Replace all current cloud records
                </label>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRunRestore()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-[10px] bg-[var(--rl-steel)] hover:bg-[var(--rl-navy)] disabled:opacity-60 text-white font-semibold text-sm cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  {busy ? 'Restoring…' : 'Confirm Restore · रिस्टोर करें'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setParsedRestore(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  className="px-4 py-2.5 min-h-[42px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-sm cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Excel / CSV Export */}
        <section className="rl-card p-4 sm:p-5 flex flex-col gap-4">
          <h2 className="text-base font-bold">
            Excel / CSV Export{' '}
            <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
              एक्सेल में खोलें
            </small>
          </h2>
          <p className="text-xs text-[var(--rl-mut)]">
            CSV फ़ाइलें Excel, Google Sheets और Numbers में सीधे खुलती हैं; हिंदी नाम सही दिखते
            हैं।
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDownloadCsv('parties')}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-sm cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Parties (CSV)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDownloadCsv('txns')}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-sm cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Transactions (CSV)
            </button>
          </div>
        </section>

        {/* Security */}
        <section className="rl-card p-4 sm:p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[var(--rl-ok)]" />
            <h2 className="text-base font-bold">
              Cloud Sync &amp; Security{' '}
              <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">सुरक्षा</small>
            </h2>
          </div>
          <p className="text-sm">
            <strong>आपका डेटा आपके खाते ({user?.email || 'Verified Account'}) में सुरक्षित है।</strong>{' '}
            Every party, transaction, contact, and reminder is stored in Cloud Firestore under
            owner-only security rules—no other user can read or modify your records.
          </p>
          <p className="text-xs text-[var(--rl-mut)]">
            Backup या Export करने से आपका मौजूदा डेटा न बदलता है, न डिलीट होता है। सिर्फ़ “आख़िरी
            बैकअप” की तारीख़ अलग से सेव होती है।
          </p>
          <p className="text-xs text-[var(--rl-mut)]">
            फ़ाइल में ग्राहकों के नाम और नंबर होते हैं — उसे सुरक्षित जगह रखें और किसी अनजान से साझा
            न करें।
          </p>
        </section>
      </div>
    </div>
  );
};
