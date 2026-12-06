import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Search,
  Send,
  Sparkles,
} from 'lucide-react';
import { useLedger } from '../context/LedgerContext';
import { auth } from '../firebase';
import { downloadBlob } from '../utils/receiptPdf';

function safeExternalUrl(raw: string): string {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

async function getResearchAuthHeaders(includeJson = false): Promise<Record<string, string>> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in to use Business Research.');
  }
  const token = await currentUser.getIdToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

interface ProgressStep {
  id: string;
  type: string;
  summary?: string;
  queries?: string[];
  urls?: string[];
}

interface Citation {
  title: string;
  url: string;
}

interface ResearchPayload {
  id: string;
  status: string;
  error: string | null;
  output: string;
  steps: ProgressStep[];
  citations: Citation[];
}

const SUGGESTED_PROMPTS = [
  'Indian MSME Samadhaan 45-day payment rule & Section 43B(h) interest calculation for overdue udhaar',
  'GST e-invoicing threshold, credit note rules, and bad debt GST adjustment rules in India',
  'Legal steps for recovering unpaid business credit (udhaar) in India: cheque bounce Section 138 vs MSME arbitration',
];

export const BusinessResearchView: React.FC = () => {
  const { showToast } = useLedger();
  const [prompt, setPrompt] = useState('');
  const [collaborative, setCollaborative] = useState(true);
  const [phase, setPhase] = useState<'idle' | 'planning' | 'awaiting_approval' | 'researching' | 'completed'>('idle');
  const [interactionId, setInteractionId] = useState<string | null>(null);
  const [data, setData] = useState<ResearchPayload | null>(null);
  const [refineText, setRefineText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopPolling();
  }, []);

  const pollInteraction = (id: string, isPlanPhase: boolean) => {
    stopPolling();
    const check = async () => {
      try {
        const headers = await getResearchAuthHeaders(false);
        const res = await fetch(`/api/research/${encodeURIComponent(id)}`, { headers });
        const json = (await res.json()) as ResearchPayload & { error?: string };
        if (!res.ok) {
          stopPolling();
          setErrorMsg(json.error || 'Failed to poll research status.');
          setPhase('idle');
          return;
        }
        setData(json);
        if (json.status === 'completed') {
          stopPolling();
          setPhase(isPlanPhase ? 'awaiting_approval' : 'completed');
        } else if (json.status === 'failed') {
          stopPolling();
          setErrorMsg(json.error || 'Research task failed.');
          setPhase('idle');
        }
      } catch (err) {
        stopPolling();
        setErrorMsg(err instanceof Error ? err.message : 'Network error while polling research.');
        setPhase('idle');
      }
    };

    void check();
    pollTimerRef.current = window.setInterval(() => {
      void check();
    }, 5000);
  };

  const handleStart = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (submitting || prompt.trim().length < 4) return;
    setErrorMsg('');
    setSubmitting(true);
    setData(null);

    try {
      const headers = await getResearchAuthHeaders(true);
      const res = await fetch('/api/research/start', {
        method: 'POST',
        headers,
        body: JSON.stringify({ prompt: prompt.trim(), collaborative }),
      });
      const json = (await res.json()) as ResearchPayload & { error?: string };
      if (!res.ok) {
        setErrorMsg(json.error || 'Could not start research.');
        return;
      }
      setInteractionId(json.id);
      setData(json);
      if (json.status === 'completed') {
        setPhase(collaborative ? 'awaiting_approval' : 'completed');
      } else {
        setPhase(collaborative ? 'planning' : 'researching');
        pollInteraction(json.id, collaborative);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error starting research.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleContinue = async (approve: boolean) => {
    if (!interactionId || submitting) return;
    const text = approve ? 'Plan looks good! Proceed with full research.' : refineText.trim();
    if (!approve && !text) return;

    setErrorMsg('');
    setSubmitting(true);
    try {
      const headers = await getResearchAuthHeaders(true);
      const res = await fetch('/api/research/continue', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          previousInteractionId: interactionId,
          input: text,
          approve,
        }),
      });
      const json = (await res.json()) as ResearchPayload & { error?: string };
      if (!res.ok) {
        setErrorMsg(json.error || 'Could not continue research.');
        return;
      }
      // Update active interaction ID to the newly returned child interaction
      setInteractionId(json.id);
      setData(json);
      setRefineText('');
      if (json.status === 'completed') {
        setPhase(approve ? 'completed' : 'awaiting_approval');
      } else {
        setPhase(approve ? 'researching' : 'planning');
        pollInteraction(json.id, !approve);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error continuing research.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async () => {
    if (!data?.output) return;
    try {
      await navigator.clipboard.writeText(data.output);
      showToast('Report copied to clipboard.');
    } catch {
      showToast('Could not copy automatically.');
    }
  };

  const handleDownloadMd = () => {
    if (!data?.output) return;
    const blob = new Blob([data.output], { type: 'text/markdown;charset=utf-8' });
    downloadBlob(`R-LAND-Research-${new Date().toISOString().slice(0, 10)}.md`, blob);
  };

  const isRunning = phase === 'planning' || phase === 'researching';

  return (
    <div className="max-w-[920px]">
      <div className="mb-5">
        <h1 className="text-[22px] sm:text-[26px] font-extrabold tracking-tight">
          Business Research
        </h1>
        <p className="text-[var(--rl-mut)] mt-0.5">
          व्यापार शोध · Autonomous web research for GST rules, MSME credit recovery, and market
          compliance.
        </p>
      </div>

      {/* Research Query Form */}
      <form
        onSubmit={(e) => void handleStart(e)}
        className="rl-card p-4 sm:p-5 flex flex-col gap-4 mb-4"
      >
        <div>
          <label htmlFor="res-q" className="block text-[13px] font-semibold mb-1.5">
            Research topic{' '}
            <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">शोध विषय</small>
          </label>
          <textarea
            id="res-q"
            rows={3}
            maxLength={1200}
            placeholder="Ask a detailed question on GST rules, MSME credit recovery, wholesale market trends, or compliance…"
            className="rl-input"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
        </div>

        <div className="flex flex-wrap gap-2">
          {SUGGESTED_PROMPTS.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => setPrompt(sample)}
              className="text-left text-xs px-3 py-1.5 rounded-[9px] border border-[var(--rl-line)] bg-[var(--rl-soft)] hover:border-[var(--rl-acc)] text-[var(--rl-ink)] transition-colors cursor-pointer"
            >
              {sample}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="flex items-center gap-2 text-[13px] font-semibold cursor-pointer">
            <input
              type="checkbox"
              className="w-4 h-4 accent-[var(--rl-steel)]"
              checked={collaborative}
              onChange={(e) => setCollaborative(e.target.checked)}
            />
            Review research plan before running
          </label>

          <button
            type="submit"
            disabled={submitting || isRunning || prompt.trim().length < 4}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-[10px] bg-[var(--rl-steel)] hover:bg-[var(--rl-navy)] disabled:opacity-60 text-white font-semibold text-sm cursor-pointer whitespace-nowrap"
          >
            {submitting || isRunning ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4 text-[#F2C230]" />
            )}
            {isRunning ? 'Researching…' : 'Start Deep Research'}
          </button>
        </div>
      </form>

      {errorMsg && (
        <div
          role="alert"
          className="mb-4 px-4 py-3.5 rounded-[10px] text-sm font-semibold bg-[var(--rl-erb)] text-[var(--rl-er)]"
        >
          {errorMsg}
        </div>
      )}

      {/* Live Progress / Proof of Work */}
      {(isRunning || (data && data.steps.length > 0)) && (
        <section className="rl-card p-4 sm:p-5 mb-4">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-base font-bold flex items-center gap-2">
              {isRunning ? (
                <Loader2 className="w-4 h-4 animate-spin text-[var(--rl-acc)]" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[var(--rl-ok)]" />
              )}
              Live Research Progress
            </h2>
            <span className="text-xs font-semibold text-[var(--rl-mut)]">
              {phase === 'planning'
                ? 'Drafting research plan…'
                : phase === 'researching'
                  ? 'Executing web research…'
                  : phase === 'awaiting_approval'
                    ? 'Plan ready for review'
                    : 'Completed'}
            </span>
          </div>

          {data && data.steps.length > 0 ? (
            <div className="space-y-2.5 max-h-[260px] overflow-y-auto pr-1">
              {data.steps.map((s) => (
                <div
                  key={s.id}
                  className="text-xs p-3 rounded-[10px] bg-[var(--rl-soft)] border border-[var(--rl-line)]"
                >
                  {s.type === 'thought' && (
                    <div>
                      <span className="font-bold text-[var(--rl-acc)] block mb-0.5">
                        Reasoning
                      </span>
                      <p className="text-[var(--rl-ink)] whitespace-pre-wrap">{s.summary}</p>
                    </div>
                  )}
                  {s.type === 'google_search_call' && (
                    <div className="flex items-start gap-2">
                      <Search className="w-3.5 h-3.5 text-[var(--rl-acc)] shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold">Web Search: </span>
                        <span className="text-[var(--rl-mut)]">
                          {s.queries?.join(' · ') || 'Searching sources…'}
                        </span>
                      </div>
                    </div>
                  )}
                  {s.type === 'url_context_call' && (
                    <div className="flex items-start gap-2">
                      <Globe className="w-3.5 h-3.5 text-[var(--rl-acc)] shrink-0 mt-0.5" />
                      <div className="break-all">
                        <span className="font-bold">Reading URL: </span>
                        <span className="text-[var(--rl-mut)]">{s.urls?.join(', ')}</span>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[var(--rl-mut)]">
              Initializing research agent and gathering initial sources…
            </p>
          )}
        </section>
      )}

      {/* Collaborative Plan Approval Controls */}
      {phase === 'awaiting_approval' && data?.output && (
        <section className="rl-card p-4 sm:p-5 mb-4 border-[#F2B705]">
          <h2 className="text-base font-bold mb-2">Proposed Research Plan</h2>
          <div className="prose prose-sm dark:prose-invert max-w-none text-sm leading-relaxed mb-4">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              urlTransform={safeExternalUrl}
              components={{
                a: ({ href, children }) => {
                  const safeHref = href ? safeExternalUrl(href) : '';
                  if (!safeHref) return <span>{children}</span>;
                  return (
                    <a href={safeHref} target="_blank" rel="noopener noreferrer">
                      {children}
                    </a>
                  );
                },
              }}
            >
              {data.output}
            </ReactMarkdown>
          </div>
          <div className="pt-3 border-t border-[var(--rl-line)] flex flex-col gap-3">
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                placeholder="Optional: refine plan focus (e.g. focus only on Maharashtra rules)…"
                className="rl-input flex-1 min-w-[200px]"
                value={refineText}
                onChange={(e) => setRefineText(e.target.value)}
              />
              <button
                type="button"
                disabled={submitting || !refineText.trim()}
                onClick={() => void handleContinue(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] disabled:opacity-50 font-semibold text-sm cursor-pointer"
              >
                <Send className="w-4 h-4" />
                Refine Plan
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleContinue(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-[10px] bg-[var(--rl-steel)] hover:bg-[var(--rl-navy)] disabled:opacity-60 text-white font-semibold text-sm cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                Approve &amp; Run Research
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Final Synthesized Report */}
      {phase === 'completed' && data?.output && (
        <section className="rl-card p-4 sm:p-6 flex flex-col gap-4">
          <div className="flex flex-wrap justify-between items-center gap-3 pb-3 border-b border-[var(--rl-line)]">
            <h2 className="text-lg font-extrabold">Research Report</h2>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-xs cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy
              </button>
              <button
                type="button"
                onClick={handleDownloadMd}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-xs cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download (.md)
              </button>
            </div>
          </div>

          <div className="prose prose-sm dark:prose-invert max-w-none leading-relaxed overflow-x-auto">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              urlTransform={safeExternalUrl}
              components={{
                a: ({ href, children }) => {
                  const safeHref = href ? safeExternalUrl(href) : '';
                  if (!safeHref) return <span>{children}</span>;
                  return (
                    <a href={safeHref} target="_blank" rel="noopener noreferrer">
                      {children}
                    </a>
                  );
                },
              }}
            >
              {data.output}
            </ReactMarkdown>
          </div>

          {data.citations.length > 0 && (
            <div className="pt-4 border-t border-[var(--rl-line)]">
              <h3 className="text-sm font-bold mb-2">Cited Sources ({data.citations.length})</h3>
              <ul className="space-y-1.5 text-xs">
                {data.citations.map((c) => {
                  const safeHref = safeExternalUrl(c.url);
                  if (!safeHref) return null;
                  return (
                    <li key={safeHref}>
                      <a
                        href={safeHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-[var(--rl-acc)] hover:underline break-all"
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        <span>{c.title}</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
