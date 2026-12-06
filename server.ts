import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load Firebase projectId for server-side ID token verification (no IAM or Admin SDK required)
const FIREBASE_PROJECT_ID: string = (() => {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
    return typeof cfg.projectId === 'string' ? cfg.projectId.trim() : '';
  } catch {
    return '';
  }
})();

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const SAFE_INTERACTION_ID_RE = /^[a-zA-Z0-9._:-]{1,200}$/;
const MAX_RESEARCH_INPUT_LEN = 1200;

interface AuthenticatedRequest extends Request {
  authUid?: string;
  authEmail?: string;
}

// Cached Google public X.509 certificates for Firebase Auth ID token verification
let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && Object.keys(cachedCerts).length > 0 && now < certsExpiresAt) {
    return cachedCerts;
  }
  const resp = await fetch(FIREBASE_CERTS_URL);
  if (!resp.ok) {
    throw new Error('Unable to fetch Firebase verification certificates.');
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(86400, Math.max(60, Number(maxAgeMatch[1]))) : 3600;
  cachedCerts = certs;
  certsExpiresAt = now + maxAgeSec * 1000;
  return certs;
}

function decodeJwtPart<T>(segment: string): T {
  const json = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(json) as T;
}

async function verifyFirebaseIdToken(
  token: string,
): Promise<{ uid: string; email: string }> {
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('Firebase project configuration is missing on the server.');
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid authentication token format.');
  }
  const [headerB64, payloadB64, signatureB64] = parts;

  const header = decodeJwtPart<{ alg?: string; kid?: string }>(headerB64);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported authentication token algorithm.');
  }

  const payload = decodeJwtPart<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
  }>(payloadB64);

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;

  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Authentication token audience mismatch.');
  }
  if (payload.iss !== expectedIssuer) {
    throw new Error('Authentication token issuer mismatch.');
  }
  if (typeof payload.sub !== 'string' || payload.sub.length < 1 || payload.sub.length > 128) {
    throw new Error('Authentication token subject is invalid.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Authentication token has expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Authentication token issued-at time is invalid.');
  }
  if (payload.email_verified !== true) {
    throw new Error('Verified email account is required.');
  }

  let certs = await getFirebasePublicCerts(false);
  let pem = certs[header.kid];
  if (!pem) {
    certs = await getFirebasePublicCerts(true);
    pem = certs[header.kid];
  }
  if (!pem) {
    throw new Error('Authentication signing key not recognized.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const sigBuf = Buffer.from(signatureB64, 'base64url');
  if (!verifier.verify(pem, sigBuf)) {
    throw new Error('Authentication token signature verification failed.');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
  };
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/);
  if (!match) {
    res.status(401).json({ error: 'Authentication required. Please sign in to R.LAND.' });
    return;
  }

  try {
    const verified = await verifyFirebaseIdToken(match[1]);
    req.authUid = verified.uid;
    req.authEmail = verified.email;
    next();
  } catch (err) {
    console.warn('Rejected unauthenticated API request:', err instanceof Error ? err.message : err);
    res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
  }
}

// Per-user research interaction ownership map (prevents cross-user access to research jobs)
const MAX_TRACKED_INTERACTIONS = 2000;
const interactionOwners = new Map<string, string>();

function recordInteractionOwner(interactionId: string, uid: string): void {
  if (!interactionId || !uid) return;
  if (interactionOwners.size >= MAX_TRACKED_INTERACTIONS) {
    const oldestKey = interactionOwners.keys().next().value;
    if (oldestKey) interactionOwners.delete(oldestKey);
  }
  interactionOwners.set(interactionId, uid);
}

// Lightweight per-user rate limiter for expensive research start/continue endpoints
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 15;
const userRateBuckets = new Map<string, number[]>();

function isRateLimited(uid: string): boolean {
  const now = Date.now();
  const recent = (userRateBuckets.get(uid) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    userRateBuckets.set(uid, recent);
    return true;
  }
  recent.push(now);
  userRateBuckets.set(uid, recent);
  return false;
}

function safeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

// Baseline HTTP security headers (iframe-compatible: intentionally omits X-Frame-Options)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('MISSING_GEMINI_API_KEY');
  }
  return new GoogleGenAI({ apiKey });
}

interface ExtractedStep {
  id: string;
  type: string;
  summary?: string;
  queries?: string[];
  urls?: string[];
}

function extractInteractionPayload(interaction: Record<string, unknown>) {
  const steps = Array.isArray(interaction.steps)
    ? (interaction.steps as Record<string, unknown>[])
    : [];

  let fullOutput = '';
  const progressSteps: ExtractedStep[] = [];
  const citations: { title: string; url: string }[] = [];
  const seenUrls = new Set<string>();

  steps.forEach((step, idx) => {
    const type = String(step.type || 'unknown');

    if (type === 'model_output') {
      const content = Array.isArray(step.content)
        ? (step.content as Record<string, unknown>[])
        : [];
      for (const item of content) {
        if (item.type === 'text' && typeof item.text === 'string') {
          fullOutput += item.text;
        }
      }
    } else if (type === 'thought') {
      const summaryArr = Array.isArray(step.summary)
        ? (step.summary as Record<string, unknown>[])
        : [];
      const text = summaryArr
        .map((c) => (typeof c.text === 'string' ? c.text : ''))
        .join('')
        .trim();
      if (text) {
        progressSteps.push({ id: `thought-${idx}`, type: 'thought', summary: text });
      }
    } else if (type === 'google_search_call') {
      const args = (step.arguments || step.query || {}) as Record<string, unknown>;
      const queries: string[] = [];
      if (Array.isArray(args.queries)) {
        args.queries.forEach((q) => {
          if (typeof q === 'string') queries.push(q);
        });
      } else if (typeof args.query === 'string') {
        queries.push(args.query);
      } else if (typeof step.query === 'string') {
        queries.push(step.query);
      }
      progressSteps.push({
        id: `search-${idx}`,
        type: 'google_search_call',
        queries,
      });
    } else if (type === 'google_search_result') {
      const results = Array.isArray(step.result)
        ? (step.result as Record<string, unknown>[])
        : [];
      for (const r of results) {
        const safeUrl = safeHttpUrl(r.url);
        const title =
          typeof r.title === 'string' && r.title.trim() ? r.title.trim().slice(0, 300) : safeUrl || '';
        if (safeUrl && !seenUrls.has(safeUrl)) {
          seenUrls.add(safeUrl);
          citations.push({ title, url: safeUrl });
        }
      }
    } else if (type === 'url_context_call') {
      const args = (step.arguments || {}) as Record<string, unknown>;
      const urls: string[] = [];
      if (Array.isArray(args.urls)) {
        args.urls.forEach((u) => {
          const valid = safeHttpUrl(u);
          if (valid) urls.push(valid);
        });
      } else if (typeof args.url === 'string') {
        const valid = safeHttpUrl(args.url);
        if (valid) urls.push(valid);
      }
      progressSteps.push({ id: `url-${idx}`, type: 'url_context_call', urls });
    }
  });

  return {
    id: String(interaction.id || ''),
    status: String(interaction.status || 'in_progress'),
    error: interaction.error ? 'Research task could not be completed.' : null,
    output: fullOutput,
    steps: progressSteps,
    citations,
  };
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw === 'MISSING_GEMINI_API_KEY') {
    return {
      status: 503,
      message:
        'GEMINI_API_KEY is not configured on the server. Add a billing-enabled API key in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message:
        'Deep Research requires a billing-enabled Gemini API key. Please add a paid API key in Settings > Secrets and try again.',
    };
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('403') || raw.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message:
        'API key permission denied or invalid. Please check your billing-enabled GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  console.error('Deep Research server error:', raw);
  return { status: 500, message: 'Deep Research request failed. Please try again.' };
}

// Protect all research API routes with verified Firebase Auth sign-in
app.use('/api/research', (req, res, next) => {
  void requireFirebaseAuth(req as AuthenticatedRequest, res, next);
});

// Start a new Deep Research interaction
app.post('/api/research/start', async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.authUid!;
    if (isRateLimited(uid)) {
      res.status(429).json({ error: 'Too many research requests. Please wait a minute and try again.' });
      return;
    }

    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const collaborative = Boolean(req.body?.collaborative);
    if (!prompt || prompt.length < 4) {
      res
        .status(400)
        .json({ error: 'Please enter a business research question (at least 4 characters).' });
      return;
    }
    if (prompt.length > MAX_RESEARCH_INPUT_LEN) {
      res
        .status(400)
        .json({ error: `Research question must be ${MAX_RESEARCH_INPUT_LEN} characters or fewer.` });
      return;
    }

    const ai = getAiClient();
    const interaction = await ai.interactions.create({
      agent: 'deep-research-preview-04-2026',
      input: prompt,
      agent_config: {
        type: 'deep-research',
        thinking_summaries: 'auto',
        collaborative_planning: collaborative,
      },
      background: true,
    } as Parameters<typeof ai.interactions.create>[0]);

    const payload = extractInteractionPayload(interaction as unknown as Record<string, unknown>);
    recordInteractionOwner(payload.id, uid);
    res.json(payload);
  } catch (err) {
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

// Refine or approve a collaborative research plan (returns a new child interaction ID)
app.post('/api/research/continue', async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.authUid!;
    if (isRateLimited(uid)) {
      res.status(429).json({ error: 'Too many research requests. Please wait a minute and try again.' });
      return;
    }

    const previousInteractionId =
      typeof req.body?.previousInteractionId === 'string'
        ? req.body.previousInteractionId.trim()
        : '';
    const input = typeof req.body?.input === 'string' ? req.body.input.trim() : '';
    const approve = Boolean(req.body?.approve);

    if (!previousInteractionId || !input) {
      res.status(400).json({ error: 'previousInteractionId and input are required.' });
      return;
    }
    if (!SAFE_INTERACTION_ID_RE.test(previousInteractionId)) {
      res.status(400).json({ error: 'Invalid interaction ID.' });
      return;
    }
    if (input.length > MAX_RESEARCH_INPUT_LEN) {
      res
        .status(400)
        .json({ error: `Refinement text must be ${MAX_RESEARCH_INPUT_LEN} characters or fewer.` });
      return;
    }

    const ownerUid = interactionOwners.get(previousInteractionId);
    if (!ownerUid || ownerUid !== uid) {
      res.status(403).json({ error: 'You do not have permission to access this research session.' });
      return;
    }

    const ai = getAiClient();
    const interaction = await ai.interactions.create({
      agent: 'deep-research-preview-04-2026',
      input,
      previous_interaction_id: previousInteractionId,
      agent_config: {
        type: 'deep-research',
        thinking_summaries: 'auto',
        collaborative_planning: !approve,
      },
      background: true,
    } as Parameters<typeof ai.interactions.create>[0]);

    const payload = extractInteractionPayload(interaction as unknown as Record<string, unknown>);
    recordInteractionOwner(payload.id, uid);
    res.json(payload);
  } catch (err) {
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

// Poll an active Deep Research interaction (owner-only)
app.get('/api/research/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const uid = req.authUid!;
    const id = String(req.params.id || '').trim();
    if (!id || !SAFE_INTERACTION_ID_RE.test(id)) {
      res.status(400).json({ error: 'Valid interaction ID is required.' });
      return;
    }

    const ownerUid = interactionOwners.get(id);
    if (!ownerUid || ownerUid !== uid) {
      res.status(403).json({ error: 'You do not have permission to view this research session.' });
      return;
    }

    const ai = getAiClient();
    const interaction = await ai.interactions.get(id);
    res.json(extractInteractionPayload(interaction as unknown as Record<string, unknown>));
  } catch (err) {
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

async function startServer() {
  const distDir = path.resolve(__dirname, 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);
  const PORT = isProd ? Number(process.env.PORT) || 3000 : 3000;
  const httpServer = http.createServer(app);

  if (isProd) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: disableHmr ? false : undefined,
        watch: disableHmr ? null : {},
      },
      appType: 'spa',
    });

    // Vite 8 injects /@vite/client even when server.hmr and server.ws are false,
    // and its default client attempts a WebSocket connection to port 24678 that fails
    // with an unhandled rejection. When DISABLE_HMR=true, serve the exact client helpers
    // (CSS style injection + no-op HMR context) without opening any WebSocket.
    if (disableHmr) {
      const noWsViteClient = [
        'const sheetsMap = new Map();',
        'let lastInsertedStyle;',
        'export function updateStyle(id, content) {',
        '  let style = sheetsMap.get(id);',
        '  if (!style) {',
        '    style = document.createElement("style");',
        '    style.setAttribute("type", "text/css");',
        '    style.setAttribute("data-vite-dev-id", id);',
        '    style.textContent = content;',
        '    if (!lastInsertedStyle) {',
        '      document.head.appendChild(style);',
        '      setTimeout(() => { lastInsertedStyle = undefined; }, 0);',
        '    } else {',
        '      lastInsertedStyle.insertAdjacentElement("afterend", style);',
        '    }',
        '    lastInsertedStyle = style;',
        '  } else if (style.textContent !== content) {',
        '    style.textContent = content;',
        '  }',
        '  sheetsMap.set(id, style);',
        '}',
        'export function removeStyle(id) {',
        '  const style = sheetsMap.get(id);',
        '  if (style) {',
        '    document.head.removeChild(style);',
        '    sheetsMap.delete(id);',
        '  }',
        '}',
        'export function createHotContext() {',
        '  return {',
        '    data: {},',
        '    accept() {},',
        '    acceptExports() {},',
        '    dispose() {},',
        '    prune() {},',
        '    decline() {},',
        '    invalidate() {},',
        '    on() {},',
        '    off() {},',
        '    send() {},',
        '  };',
        '}',
        'export function injectQuery(url, queryToInject) {',
        '  if (url[0] !== "." && url[0] !== "/") return url;',
        '  const pathname = url.replace(/[?#].*$/, "");',
        '  const { search, hash } = new URL(url, "http://vite.dev");',
        '  return `${pathname}?${queryToInject}${search ? "&" + search.slice(1) : ""}${hash || ""}`;',
        '}',
        'export class ErrorOverlay extends HTMLElement {}',
      ].join('\n');

      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript').send(noWsViteClient);
      });
    }

    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`R.LAND server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
