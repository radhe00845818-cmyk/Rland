import React from 'react';
import { ShieldCheck, Cloud, FileText, Lock } from 'lucide-react';
import { RLAND_LOGO } from '../constants/logo';
import { useLedger } from '../context/LedgerContext';

export const AuthGate: React.FC = () => {
  const { signInWithGoogle, signingIn, authError } = useLedger();

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[var(--rl-bg)] text-[var(--rl-ink)]">
      {/* Left Brand Panel */}
      <div className="lg:w-[46%] bg-[#10243A] text-white p-8 sm:p-12 lg:p-16 flex flex-col justify-between border-b-4 lg:border-b-0 lg:border-r-4 border-[#F2B705]">
        <div className="flex items-center gap-3.5">
          <img
            src={RLAND_LOGO}
            alt="R.LAND logo"
            className="w-14 h-14 object-contain shrink-0"
          />
          <div>
            <div className="text-2xl font-extrabold tracking-[0.05em] leading-tight">R.LAND</div>
            <div className="text-sm font-medium text-[#F2C230]">Udhaar &amp; loan ledger</div>
          </div>
        </div>

        <div className="my-10 lg:my-0 space-y-5 max-w-md">
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight text-balance">
            Your business udhaar &amp; loan ledger, securely synced everywhere.
          </h1>
          <p className="text-[#B7C6D6] text-base leading-relaxed">
            अपना उधार और लेन-देन का पूरा हिसाब सुरक्षित रखें — पार्टी प्रबंधन, पीडीएफ रसीद, व्हाट्सऐप शेयर और क्लाउड बैकअप के साथ।
          </p>

          <div className="pt-4 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm text-[#D6E2EE]">
            <div className="flex items-start gap-2.5">
              <Cloud className="w-5 h-5 text-[#F2C230] shrink-0 mt-0.5" />
              <span>Real-time cloud sync across Android &amp; Desktop</span>
            </div>
            <div className="flex items-start gap-2.5">
              <FileText className="w-5 h-5 text-[#F2C230] shrink-0 mt-0.5" />
              <span>Instant PDF &amp; WhatsApp receipts with running balance</span>
            </div>
            <div className="flex items-start gap-2.5">
              <Lock className="w-5 h-5 text-[#F2C230] shrink-0 mt-0.5" />
              <span>Private owner-only database isolation</span>
            </div>
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-5 h-5 text-[#F2C230] shrink-0 mt-0.5" />
              <span>JSON backup, restore &amp; Excel CSV exports</span>
            </div>
          </div>
        </div>

        <div className="text-xs text-[#8DA2B8]">
          R.LAND Business Ledger · Bilingual English &amp; Hindi
        </div>
      </div>

      {/* Right Sign-In Panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-12">
        <div className="rl-card w-full max-w-md p-7 sm:p-9 space-y-6">
          <div className="space-y-1.5">
            <h2 className="text-2xl font-extrabold tracking-tight">Sign in to R.LAND</h2>
            <p className="text-sm text-[var(--rl-mut)]">
              लॉगिन करें · Access your private udhaar records securely with Google Sign-In.
            </p>
          </div>

          {authError && (
            <div
              role="alert"
              className="p-3.5 rounded-[10px] text-sm font-semibold bg-[var(--rl-erb)] text-[var(--rl-er)]"
            >
              {authError}
            </div>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={() => void signInWithGoogle()}
            className="w-full min-h-[48px] px-5 py-3 rounded-[10px] bg-[#24415D] hover:bg-[#10243A] disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-3 transition-colors cursor-pointer"
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M12 5.04c1.9 0 3.61.66 4.96 1.95l3.72-3.72C18.43 1.19 15.48 0 12 0 7.31 0 3.26 2.69 1.29 6.61l4.33 3.36C6.64 6.91 9.1 5.04 12 5.04z"
              />
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.71 2.88c2.17-2 3.71-4.94 3.71-8.7z"
              />
              <path
                fill="#FBBC05"
                d="M5.62 14.03a7.14 7.14 0 0 1 0-4.06L1.29 6.61a11.98 11.98 0 0 0 0 10.78l4.33-3.36z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.71-2.88c-1.08.72-2.45 1.16-4.22 1.16-2.9 0-5.36-1.87-6.38-4.54l-4.33 3.36C3.26 21.31 7.31 24 12 24z"
              />
            </svg>
            <span>{signingIn ? 'Signing in…' : 'Continue with Google · गूगल से लॉगिन करें'}</span>
          </button>

          <div className="pt-4 border-t border-[var(--rl-line)] space-y-2 text-xs text-[var(--rl-mut)] leading-relaxed">
            <p>
              <strong className="text-[var(--rl-ink)]">Zero dummy data:</strong> Your ledger starts
              clean and belongs only to your verified Google account.
            </p>
            <p>
              If you have existing R.LAND records saved in this browser or a JSON backup file, you
              can import them immediately after signing in.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
