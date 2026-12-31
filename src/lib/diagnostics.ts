import { invoke } from '@tauri-apps/api/core';
import { getVersion } from '@tauri-apps/api/app';

type DiagnosticEntry = {
  timestamp: string;
  source: string;
  message: string;
  stack?: string;
  context?: Record<string, unknown>;
};

const STORAGE_KEY = 'liba-bilancia-diagnostics-v1';
const MAX_ENTRIES = 80;
const SENSITIVE_KEY = /(password|passwd|token|secret|authorization|cookie|api[_-]?key|credential|session[_-]?key)/i;

let currentContext: Record<string, unknown> = {};

function redactText(value: string, maxLength = 12000) {
  return value
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[redacted-jwt]')
    .replace(/([?&](?:access_token|refresh_token|token|password|apikey|api_key|secret)=)[^&#\s]*/gi, '$1[redacted]')
    .replace(/\b(password|passwd|token|secret|authorization|cookie|refresh_token|access_token|api[_-]?key)\s*([=:]\s*)(?:"[^"]*"|'[^']*'|[^\s,;&]+)/gi, '$1$2[redacted]')
    .slice(0, maxLength);
}

function sanitizeValue(value: unknown, key = '', depth = 0): unknown {
  if (SENSITIVE_KEY.test(key)) return '[redacted]';
  if (depth > 5) return '[truncated]';
  if (typeof value === 'string') return redactText(value, 2000);
  if (typeof value === 'number' || typeof value === 'boolean' || value == null) return value;
  if (Array.isArray(value)) return value.slice(0, 30).map(item => sanitizeValue(item, '', depth + 1));
  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [childKey, childValue] of Object.entries(value as Record<string, unknown>).slice(0, 40)) {
      output[childKey] = sanitizeValue(childValue, childKey, depth + 1);
    }
    return output;
  }
  return String(value);
}

function safeContext(context: Record<string, unknown>) {
  return sanitizeValue(context) as Record<string, unknown>;
}

function stringifyError(error: unknown) {
  if (error instanceof Error) return { message: error.message || error.name || 'Error', stack: error.stack };
  if (typeof error === 'string') return { message: error };
  try {
    return { message: JSON.stringify(error, Object.getOwnPropertyNames((error ?? {}) as object)) };
  } catch {
    return { message: String(error) };
  }
}

function readLocal(): DiagnosticEntry[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(-MAX_ENTRIES).map((value): DiagnosticEntry => {
      const entry = value && typeof value === 'object' ? value as Partial<DiagnosticEntry> : {};
      const context = entry.context && typeof entry.context === 'object'
        ? safeContext(entry.context)
        : undefined;
      return {
        timestamp: redactText(String(entry.timestamp ?? ''), 80),
        source: redactText(String(entry.source ?? 'unknown'), 120),
        message: redactText(String(entry.message ?? ''), 4000),
        ...(typeof entry.stack === 'string' ? { stack: redactText(entry.stack, 12000) } : {}),
        ...(context ? { context } : {}),
      };
    });
  } catch {
    return [];
  }
}

function writeLocal(entries: DiagnosticEntry[]) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(-MAX_ENTRIES))); } catch {}
}

export function setDiagnosticContext(context: Record<string, unknown>) {
  currentContext = safeContext({ ...currentContext, ...context });
}

export function recordDiagnosticEvent(source: string, context?: Record<string, unknown>) {
  const entry: DiagnosticEntry = {
    timestamp: new Date().toISOString(),
    source: redactText(source, 120),
    message: 'Diagnostic breadcrumb',
    context: safeContext({ ...currentContext, ...(context ?? {}) }),
  };
  const entries = readLocal();
  entries.push(entry);
  writeLocal(entries);
  // Local storage is written synchronously first; native persistence is best effort.
  void invoke('write_diagnostic_log', { payload: JSON.stringify(entry) }).catch(() => {});
}

export async function reportDiagnostic(source: string, error: unknown, context?: Record<string, unknown>) {
  const details = stringifyError(error);
  const entry: DiagnosticEntry = {
    timestamp: new Date().toISOString(),
    source: redactText(source, 120),
    message: redactText(details.message, 4000),
    stack: details.stack ? redactText(details.stack, 12000) : undefined,
    context: safeContext({ ...currentContext, ...(context ?? {}) }),
  };

  const entries = readLocal();
  entries.push(entry);
  writeLocal(entries);

  try {
    await invoke('write_diagnostic_log', { payload: JSON.stringify(entry) });
  } catch {
    // Diagnostics must never become a new source of failure.
  }
}

async function readNativeLog() {
  try { return await invoke<string>('read_diagnostic_log'); } catch { return ''; }
}

function latestLifecycleStatus(nativeLog: string) {
  const statusLines = nativeLog.split(/\r?\n/).filter(line =>
    /\|\s*(app\.previous_session_unclean|app\.session_exit_clean|rust\.panic)\s*\|/.test(line)
  );
  return statusLines[statusLines.length - 1] ?? '';
}

export async function getDiagnosticReport() {
  const entries = readLocal();
  let version = 'unknown';
  try { version = await getVersion(); } catch {}
  const nativeLog = redactText(await readNativeLog(), 50000);
  const latestStatus = latestLifecycleStatus(nativeLog);
  const sessionStartLine = nativeLog.split(/\r?\n/).filter(line => /\|\s*app\.session_started\s*\|/.test(line)).slice(-1)[0] ?? '';
  const sessionStartTimestamp = sessionStartLine.match(/^(\S+)/)?.[1];
  const sessionStartMs = sessionStartTimestamp ? Date.parse(sessionStartTimestamp) : 0;
  const frontendError = entries.some(item =>
    item.timestamp && Date.parse(item.timestamp) >= sessionStartMs
    && ['react.error-boundary', 'window.error', 'unhandledrejection', 'wellbeing.visual', 'wellbeing.start'].includes(item.source)
  );
  const previousCrashDetected = /app\.previous_session_unclean|rust\.panic/.test(latestStatus) || frontendError;

  const report = {
    previousCrashDetected,
    product: 'Liba Bilancia',
    appVersion: version,
    generatedAt: new Date().toISOString(),
    userAgent: redactText(navigator.userAgent, 500),
    online: navigator.onLine,
    context: safeContext(currentContext),
    recentFrontendEvents: entries.slice(-30),
    nativeLog,
  };

  return { previousCrashDetected, text: JSON.stringify(report, null, 2) };
}

export async function clearDiagnostics() {
  try { localStorage.removeItem(STORAGE_KEY); } catch {}
  try { await invoke('clear_diagnostic_log'); } catch {}
  currentContext = {};
}
