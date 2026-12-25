export interface TelemetryConfig {
  url?: string;
  key?: string;
  fetchFn?: typeof fetch;
  force?: boolean;
}

const DEFAULT_SUPABASE_URL = 'https://erciivvuezroikacpjuy.supabase.co';
const DEFAULT_SUPABASE_KEY = 'sb_publishable_vjWG3ff75cbWmgExiSCCqQ_-BPmJhzx';
const GAME_ID = 'operacao-rasante';
const GAME_VERSION = '1.1';
const MAX_UNIQUE_ERRORS = 20;

const sentErrors = new Set<string>();
let cachedSessionId: string | null = null;

function getEnvVar(name: string): string | undefined {
  try {
    const env = (import.meta as { env?: Record<string, string | undefined> }).env;
    const val = env?.[name];
    return typeof val === 'string' && val.trim().length > 0 ? val.trim() : undefined;
  } catch {
    return undefined;
  }
}

function getSessionId(): string {
  if (cachedSessionId) return cachedSessionId;
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      cachedSessionId = crypto.randomUUID();
      return cachedSessionId;
    }
  } catch {
    // Fallback below
  }
  cachedSessionId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return cachedSessionId;
}

function isLocalhost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

export function detectDevice(): 'mobile' | 'desktop' {
  if (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) return 'mobile';
  return 'desktop';
}

export function detectPlatform(): string {
  try {
    if (typeof window === 'undefined') return 'node';
    const host = window.location?.hostname ?? '';
    const ref = typeof document !== 'undefined' ? (document.referrer ?? '') : '';
    const combined = `${host} ${ref}`.toLowerCase();
    if (combined.includes('itch.io') || combined.includes('hwcdn.net')) return 'itch';
    if (isLocalhost(host)) return 'local';
    return 'web';
  } catch {
    return 'web';
  }
}

function shouldSkip(overrideConfig?: TelemetryConfig): boolean {
  if (overrideConfig?.url || overrideConfig?.force) return false;
  if (typeof window === 'undefined' || typeof fetch !== 'function') return true;
  try {
    if (isLocalhost(window.location?.hostname ?? '')) return true;
  } catch {
    return true;
  }
  return false;
}

export function trackEvent(
  event_name: string,
  meta?: Record<string, unknown>,
  overrideConfig?: TelemetryConfig,
): void {
  try {
    if (shouldSkip(overrideConfig)) return;
    const baseUrl = (overrideConfig?.url ?? getEnvVar('VITE_SUPABASE_URL') ?? DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
    const key = overrideConfig?.key ?? getEnvVar('VITE_SUPABASE_ANON_KEY') ?? DEFAULT_SUPABASE_KEY;
    const fetchFn = overrideConfig?.fetchFn ?? (typeof fetch === 'function' ? fetch : undefined);
    if (!fetchFn) return;

    const payload = {
      game_id: GAME_ID,
      version: GAME_VERSION,
      session_id: getSessionId(),
      platform: detectPlatform(),
      device: detectDevice(),
      event_name,
      meta: meta ?? {},
    };

    void fetchFn(`${baseUrl}/rest/v1/game_events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: key,
        Authorization: `Bearer ${key}`,
        Prefer: 'return=minimal',
      },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Telemetry must never break gameplay
  }
}

export function installErrorTelemetry(overrideConfig?: TelemetryConfig): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {};
  }

  const sendError = (key: string, meta: Record<string, unknown>) => {
    if (sentErrors.has(key) || sentErrors.size >= MAX_UNIQUE_ERRORS) return;
    sentErrors.add(key);
    trackEvent('client_error', meta, overrideConfig);
  };

  const onError = (e: ErrorEvent) => {
    const message = String(e.message || 'Unknown error').slice(0, 240);
    const source = String(e.filename || '').slice(0, 160);
    const key = `err:${message}|${source}|${e.lineno || 0}`;
    sendError(key, { message, source, line: e.lineno || 0, col: e.colno || 0 });
  };

  const onRejection = (e: PromiseRejectionEvent) => {
    const reason = e.reason;
    const message = String(reason instanceof Error ? reason.message : reason ?? 'Unhandled rejection').slice(0, 240);
    sendError(`rej:${message}`, { message, kind: 'unhandledrejection' });
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}
