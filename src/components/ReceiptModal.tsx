import React, { useEffect, useMemo, useState } from 'react';
import { Download, ImageDown, Printer, X } from 'lucide-react';
import { RLAND_LOGO } from '../constants/logo';
import { useLedger } from '../context/LedgerContext';
import type { NavId, ReceiptData } from '../types/ledger';
import {
  buildReceiptData,
  formatMobile,
  inr2,
  nameOf,
  safeFilenameSegment,
  validateMobile,
} from '../utils/ledger';
import {
  downloadBlob,
  generateReceiptPdfBlob,
  generateReceiptPngBlob,
  receiptNoticeText,
} from '../utils/receiptPdf';
import { WhatsAppIcon } from './WhatsAppIcon';

export type ReceiptModalState =
  | null
  | { type: 'receipt'; txId: string; autoPrint?: boolean }
  | { type: 'share'; txId: string; who: 'party' | 'team' };

interface Recipient {
  name: string;
  mobile: string;
  role: 'Party' | 'Team';
}

interface Props {
  modal: ReceiptModalState;
  onClose: () => void;
  onSwitchToShare: (txId: string, who: 'party' | 'team') => void;
  onSwitchToPrint: (txId: string) => void;
  onNavigate: (
    nav: NavId,
    opts?: { reminderTab?: 'contacts' | 'schedule' | 'history' | 'settings' },
  ) => void;
}

function buildWhatsAppReceiptMessage(receipt: ReceiptData): string {
  const txType = receipt.give ? 'Udhaar Given (उधार दिया)' : 'Payment Received (भुगतान प्राप्त)';
  const modeText = receipt.mode ? receipt.mode : '—';
  const noteText = receipt.note ? receipt.note : '—';

  const lines: string[] = [
    '*R.LAND – Udhaar & Loan Ledger*',
    '*OFFICIAL RECEIPT / आधिकारिक रसीद*',
    '────────────────────',
    `*${receipt.contactPerson ? 'Party / Business' : 'Party Name'}:* ${receipt.party}`,
  ];

  if (receipt.contactPerson) {
    lines.push(`*Contact Person:* ${receipt.contactPerson}`);
  }

  lines.push(
    `*Mobile:* ${receipt.mobile}`,
    '',
    `*Reference No.:* ${receipt.no}`,
    `*Transaction Type:* ${txType}`,
    `*Date:* ${receipt.dateTxt}`,
    `*Amount:* ${inr2(receipt.amount)}`,
    `*Payment Mode:* ${modeText}`,
    `*Note:* ${noteText}`,
    '────────────────────',
    `*Current Outstanding Balance:* ${inr2(receipt.now)}`,
    '────────────────────',
    receiptNoticeText(receipt.give),
    '',
    '_This is a computer-generated receipt · R.LAND_',
  );

  return lines.join('\n');
}

export const ReceiptModal: React.FC<Props> = ({
  modal,
  onClose,
  onSwitchToShare,
  onSwitchToPrint,
  onNavigate,
}) => {
  const {
    allParties,
    parties,
    transactions,
    contacts,
    settings,
    logManualMessage,
    showToast,
  } = useLedger();

  const [pngBlob, setPngBlob] = useState<Blob | null>(null);
  const [pngPreviewUrl, setPngPreviewUrl] = useState<string>('');
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [downloadingPng, setDownloadingPng] = useState(false);

  const receipt = useMemo(
    () => (modal ? buildReceiptData(modal.txId, allParties, transactions) : null),
    [modal, allParties, transactions],
  );

  const tx = useMemo(
    () => (modal ? transactions.find((x) => x.id === modal.txId) : undefined),
    [modal, transactions],
  );

  const activeParty = useMemo(
    () => (tx ? parties.find((p) => p.id === tx.pid) : undefined),
    [tx, parties],
  );

  useEffect(() => {
    if (!modal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [modal, onClose]);

  useEffect(() => {
    if (modal?.type === 'receipt' && modal.autoPrint && receipt) {
      const t = window.setTimeout(() => {
        try {
          window.print();
        } catch {
          // ignore print failure
        }
      }, 120);
      return () => window.clearTimeout(t);
    }
  }, [modal, receipt]);

  // Generate PNG receipt preview & blob when share modal opens
  useEffect(() => {
    if (modal?.type !== 'share' || !receipt) {
      setPngBlob(null);
      setPngPreviewUrl('');
      return;
    }
    let cancelled = false;
    let objectUrl = '';
    setPngBlob(null);
    setPngPreviewUrl('');

    generateReceiptPngBlob(receipt)
      .then((b) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(b);
        setPngBlob(b);
        setPngPreviewUrl(objectUrl);
      })
      .catch(() => {
        // non-blocking preview error; Save PNG regenerates on demand
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [modal, receipt]);

  if (!modal || !receipt) return null;

  const handleDownloadPdf = async () => {
    if (downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      const blob = await generateReceiptPdfBlob(receipt);
      downloadBlob(`Receipt-${safeFilenameSegment(receipt.no)}.pdf`, blob);
    } catch {
      showToast('Could not create the PDF. Please use Print Receipt and choose Save as PDF.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleDownloadPng = async () => {
    if (downloadingPng) return;
    setDownloadingPng(true);
    try {
      const blob = pngBlob || (await generateReceiptPngBlob(receipt));
      downloadBlob(`R-LAND-Receipt-${safeFilenameSegment(receipt.no)}.png`, blob);
    } catch {
      showToast('Could not save the PNG image. Please try Download PDF or Print Receipt.');
    } finally {
      setDownloadingPng(false);
    }
  };

  const handlePrint = () => {
    try {
      window.print();
    } catch {
      showToast('Please use your browser Print option (Ctrl+P).');
    }
  };

  if (modal.type === 'receipt') {
    const notice = receiptNoticeText(receipt.give);
    return (
      <div
        className="rl-print-overlay fixed inset-0 z-50 bg-[#06101C]/65 grid place-items-center p-4 overflow-auto"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Receipt"
          className="rl-print-dialog bg-[var(--rl-card)] text-[var(--rl-ink)] w-full max-w-[560px] rounded-[14px] p-5 sm:p-6 shadow-2xl border border-[var(--rl-line)]"
        >
          {/* Official White, Navy-Blue & Gold Receipt Paper */}
          <div className="bg-white text-[#10243A] border border-[#D5DEE8] rounded-[12px] overflow-hidden tabular-nums">
            <div className="rl-receipt-header bg-[#10243A] text-white flex justify-between items-center px-5 py-4 border-b-[4px] border-[#F2B705]">
              <div className="flex items-center gap-3">
                <img
                  src={RLAND_LOGO}
                  alt="R.LAND logo"
                  className="w-[52px] h-[52px] object-contain shrink-0"
                />
                <div>
                  <div className="font-extrabold text-[22px] tracking-[0.05em] leading-tight">
                    R.LAND
                  </div>
                  <div className="text-xs font-medium text-[#F2C230]">Udhaar &amp; Loan Ledger</div>
                </div>
              </div>
              <div className="text-right">
                <div className="font-extrabold tracking-[0.08em] text-[13px]">OFFICIAL RECEIPT</div>
                <div
                  className={`text-[11px] font-bold mt-0.5 ${
                    receipt.give ? 'text-[#F2C230]' : 'text-[#7CE0B2]'
                  }`}
                >
                  {receipt.give ? 'UDHAAR GIVEN' : 'PAYMENT RECEIVED'}
                </div>
              </div>
            </div>

            {/* Party / Business Name first, Person / Contact Name directly below */}
            <div className="px-5 pt-4 pb-3 flex justify-between items-start gap-4">
              <div className="min-w-0">
                <span className="block text-[11px] font-bold tracking-wide text-[#5B6B7D]">
                  {receipt.contactPerson ? 'PARTY / BUSINESS' : 'PARTY NAME'}
                </span>
                <div className="text-[17px] font-extrabold text-[#10243A] break-words leading-snug mt-0.5">
                  {receipt.party}
                </div>
                {receipt.contactPerson && (
                  <div className="text-xs font-semibold text-[#425468] mt-0.5 break-words">
                    Contact Person: {receipt.contactPerson}
                  </div>
                )}
              </div>
              <div className="text-right shrink-0">
                <span className="block text-[11px] font-bold tracking-wide text-[#5B6B7D]">
                  MOBILE
                </span>
                <strong className="text-xs sm:text-sm text-[#24415D]">{receipt.mobile}</strong>
              </div>
            </div>

            {/* Transaction Details */}
            <div className="flex justify-between gap-4 px-5 py-2.5 border-t border-[#E1E6EC]">
              <span className="text-xs text-[#5B6B7D]">Reference No.</span>
              <strong className="text-right">{receipt.no}</strong>
            </div>
            <div className="flex justify-between gap-4 px-5 py-2.5 border-t border-[#E1E6EC]">
              <span className="text-xs text-[#5B6B7D]">Transaction Type</span>
              <strong
                className={`text-right ${receipt.give ? 'text-[#9A6414]' : 'text-[#1E7F5C]'}`}
              >
                {receipt.give ? 'Udhaar Given' : 'Payment Received'}
              </strong>
            </div>
            <div className="flex justify-between gap-4 px-5 py-2.5 border-t border-[#E1E6EC]">
              <span className="text-xs text-[#5B6B7D]">Date</span>
              <strong className="text-right">{receipt.dateTxt}</strong>
            </div>
            <div className="flex justify-between gap-4 px-5 py-2.5 border-t border-[#E1E6EC]">
              <span className="text-xs text-[#5B6B7D]">Payment Mode</span>
              <strong className="text-right">{receipt.mode || '—'}</strong>
            </div>
            <div className="flex justify-between gap-4 px-5 py-2.5 border-t border-[#E1E6EC]">
              <span className="text-xs text-[#5B6B7D]">Note</span>
              <strong className="text-right break-words max-w-[65%]">{receipt.note || '—'}</strong>
            </div>

            {/* Amount Box */}
            <div
              className={`rl-receipt-amount mx-5 my-3 rounded-[10px] px-4 py-3 flex justify-between items-center border ${
                receipt.give
                  ? 'bg-[#F4F6F9] border-[#D8E0E9]'
                  : 'bg-[#E7F6EF] border-[#B7E2CE]'
              }`}
            >
              <div>
                <span className="block text-xs text-[#5B6B7D]">Transaction Amount</span>
                <span
                  className={`text-[11px] font-bold ${
                    receipt.give ? 'text-[#9A6414]' : 'text-[#1E7F5C]'
                  }`}
                >
                  {receipt.give ? 'Udhaar Given' : 'Payment Received'}
                </span>
              </div>
              <strong
                className={`text-2xl sm:text-[26px] font-extrabold ${
                  receipt.give ? 'text-[#10243A]' : 'text-[#156A4C]'
                }`}
              >
                {inr2(receipt.amount)}
              </strong>
            </div>

            {/* Separate Highlighted Current Outstanding Balance Section */}
            <div
              className={`rl-receipt-amount mx-5 mb-3 rounded-[10px] px-4 py-3.5 flex justify-between items-center gap-3 border ${
                receipt.now > 0
                  ? 'bg-[#FDF8E8] border-[#E8CF82]'
                  : 'bg-[#E8F6EF] border-[#B4E0CA]'
              }`}
            >
              <div>
                <div className="text-xs font-bold text-[#10243A]">Current Outstanding Balance</div>
                <div className="text-[11px] text-[#5B6B7D]">
                  वर्तमान बकाया राशि · After txn: {inr2(receipt.after)}
                </div>
              </div>
              <strong
                className={`text-xl sm:text-2xl font-extrabold shrink-0 ${
                  receipt.now > 0 ? 'text-[#9A6414]' : 'text-[#156A4C]'
                }`}
              >
                {inr2(receipt.now)}
              </strong>
            </div>

            {/* Polite Hindi Reminder (Udhaar Given) or Thank-You Confirmation (Payment Received) */}
            <div
              className={`mx-5 mb-3.5 rounded-[10px] px-4 py-3 text-xs leading-relaxed text-center font-semibold border ${
                receipt.give
                  ? 'bg-[#F8FAFC] border-[#DDE5EE] text-[#10243A]'
                  : 'bg-[#F1FAF5] border-[#CBEAD9] text-[#156A4C]'
              }`}
            >
              {notice}
            </div>

            {/* Professional Footer */}
            <div className="px-5 py-3 text-center border-t-2 border-[#F2B705]">
              <div className="text-xs font-extrabold text-[#10243A]">
                R.LAND · Udhaar &amp; Loan Ledger
              </div>
              <div className="text-[11px] text-[#5B6B7D] mt-0.5">
                This is a computer-generated receipt. Thank you for your business.
              </div>
            </div>
          </div>

          {/* Separate PDF Download, Save PNG & Print Options */}
          <div className="rl-no-print flex flex-wrap justify-end gap-2 mt-5">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-sm cursor-pointer"
            >
              <X className="w-4 h-4" />
              Close
            </button>
            <button
              type="button"
              disabled={downloadingPng}
              onClick={() => void handleDownloadPng()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] disabled:opacity-60 font-semibold text-sm cursor-pointer"
            >
              <ImageDown className="w-4 h-4" />
              {downloadingPng ? 'Saving…' : 'Save PNG'}
            </button>
            <button
              type="button"
              disabled={downloadingPdf}
              onClick={() => void handleDownloadPdf()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] disabled:opacity-60 font-semibold text-sm cursor-pointer"
            >
              <Download className="w-4 h-4" />
              {downloadingPdf ? 'Preparing…' : 'Download PDF'}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-[10px] bg-[var(--rl-steel)] hover:bg-[var(--rl-navy)] text-white font-semibold text-sm cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Print Receipt
            </button>
          </div>

          <div className="rl-no-print flex flex-wrap gap-2.5 mt-3">
            <button
              type="button"
              onClick={() => onSwitchToShare(modal.txId, 'party')}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-[10px] bg-[#178A4C] hover:bg-[#11703D] text-white font-semibold text-sm cursor-pointer whitespace-nowrap"
            >
              <WhatsAppIcon />
              Send Receipt to Party
            </button>
            <button
              type="button"
              onClick={() => onSwitchToShare(modal.txId, 'team')}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-[10px] bg-[#178A4C] hover:bg-[#11703D] text-white font-semibold text-sm cursor-pointer whitespace-nowrap"
            >
              <WhatsAppIcon />
              Send Receipt to Team
            </button>
          </div>

          <p className="rl-no-print text-xs text-[var(--rl-mut)] mt-3">
            If printing does not open, use your browser’s Print option (Ctrl+P).
          </p>
        </div>
      </div>
    );
  }

  // Share mode
  if (!activeParty) {
    return (
      <div
        className="fixed inset-0 z-50 bg-[#06101C]/65 grid place-items-center p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Send receipt"
          className="bg-[var(--rl-card)] text-[var(--rl-ink)] w-full max-w-[480px] rounded-[14px] p-6 shadow-2xl border border-[var(--rl-line)] space-y-4"
        >
          <h2 className="text-lg font-bold">Party Removed</h2>
          <p className="text-sm text-[var(--rl-mut)]">
            यह पार्टी हटाई गई है। रसीद भेजने से पहले Manage Parties में Restore करें।
          </p>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-[10px] bg-[var(--rl-steel)] text-white font-semibold text-sm cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isTeam = modal.who === 'team';
  const recipients: Recipient[] = isTeam
    ? (settings.team || [])
        .map((id) => contacts.find((c) => c.id === id && c.kind === 'team'))
        .filter((c): c is NonNullable<typeof c> => Boolean(c))
        .map((c) => ({ name: c.name, mobile: c.mobile, role: 'Team' }))
    : validateMobile(activeParty.mobile)
      ? [{ name: nameOf(activeParty), mobile: activeParty.mobile, role: 'Party' }]
      : [];

  const receiptMessage = buildWhatsAppReceiptMessage(receipt);
  const waDirectUrl = (r: Recipient) =>
    `https://wa.me/91${String(r.mobile || '').replace(/\D/g, '')}?text=${encodeURIComponent(receiptMessage)}`;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#06101C]/65 grid place-items-center p-4 overflow-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Send receipt"
        className="bg-[var(--rl-card)] text-[var(--rl-ink)] w-full max-w-[580px] rounded-[14px] p-5 sm:p-6 shadow-2xl border border-[var(--rl-line)] max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3 mb-2">
          <div>
            <h2 className="text-lg font-bold">
              {isTeam ? 'Send Receipt to Team' : 'Send Receipt to Party'}{' '}
              <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">रसीद भेजें</small>
            </h2>
            <p className="text-xs text-[var(--rl-mut)] mt-0.5 tabular-nums">
              {receipt.no} · {receipt.give ? 'Udhaar Given' : 'Payment Received'}{' '}
              {inr2(receipt.amount)} · {receipt.dateTxt} · {receipt.party}
              {receipt.contactPerson ? ` (${receipt.contactPerson})` : ''}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="w-9 h-9 rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] grid place-items-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Official White, Navy & Gold Receipt Preview */}
        {pngPreviewUrl && (
          <div className="mb-3 rounded-[10px] bg-[var(--rl-soft)] p-2.5 flex flex-col items-center">
            <img
              src={pngPreviewUrl}
              alt={`R.LAND Receipt ${receipt.no}`}
              className="max-h-[300px] w-auto rounded-[8px] border border-[var(--rl-line)] object-contain shadow-xs"
            />
          </div>
        )}

        {/* Recipient Row(s) with Single Main WhatsApp Direct Button */}
        {recipients.length ? (
          <div>
            {recipients.map((r, idx) => (
              <div
                key={`${r.mobile}-${idx}`}
                className="flex flex-wrap gap-3 justify-between items-center py-3 border-t border-[var(--rl-line)]"
              >
                <div className="min-w-0">
                  <div className="font-bold">
                    {r.name}{' '}
                    <span className="text-xs font-semibold text-[var(--rl-acc)] ml-1">
                      · {r.role}
                    </span>
                  </div>
                  <div className="text-xs text-[var(--rl-mut)] tabular-nums">
                    +91 {formatMobile(r.mobile)}
                  </div>
                </div>
                <a
                  href={waDirectUrl(r)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    void logManualMessage({
                      name: r.name,
                      mobile: r.mobile,
                      tpl: `receipt ${receipt.no}`,
                      text: receiptMessage,
                    });
                  }}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-[10px] bg-[#178A4C] hover:bg-[#11703D] text-white font-semibold text-sm whitespace-nowrap transition-colors"
                >
                  <WhatsAppIcon />
                  <span>WhatsApp पर रसीद भेजें</span>
                </a>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-3.5 rounded-[10px] text-sm font-semibold bg-[var(--rl-wnb)] text-[var(--rl-wn)]">
            {isTeam ? (
              <>
                Default Team Recipients अभी चुनी नहीं गई हैं।{' '}
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigate('reminders', { reminderTab: 'contacts' });
                  }}
                  className="underline font-bold cursor-pointer"
                >
                  Reminder Contacts
                </button>{' '}
                में Team चुनकर सेव करें।
              </>
            ) : (
              'इस पार्टी का मोबाइल नंबर सही नहीं है।'
            )}
          </div>
        )}

        <div className="mt-3 p-3.5 rounded-[10px] bg-[var(--rl-soft)] text-xs leading-relaxed">
          बटन दबाते ही सीधे ऊपर दिए नंबर की WhatsApp चैट खुल जाएगी और रसीद का पूरा संदेश पहले से
          भरा होगा। संदेश भेजने के लिए WhatsApp में <strong>Send आप खुद दबाएँगे</strong>।
        </div>

        {/* Separate Download PDF, Save PNG & Print Options */}
        <div className="flex flex-wrap items-center justify-between gap-2 mt-4 pt-3 border-t border-[var(--rl-line)]">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={downloadingPdf}
              onClick={() => void handleDownloadPdf()}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] disabled:opacity-60 font-semibold text-xs cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {downloadingPdf ? 'Preparing PDF…' : 'Download PDF'}
            </button>
            <button
              type="button"
              disabled={downloadingPng}
              onClick={() => void handleDownloadPng()}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] disabled:opacity-60 font-semibold text-xs cursor-pointer"
            >
              <ImageDown className="w-3.5 h-3.5" />
              {downloadingPng ? 'Saving PNG…' : 'Save PNG'}
            </button>
            <button
              type="button"
              onClick={() => onSwitchToPrint(modal.txId)}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-xs cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 min-h-[40px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-sm cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
