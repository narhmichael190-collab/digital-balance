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

let currentContext: Record<string, unknown> = {};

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
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.slice(-MAX_ENTRIES) : [];
  } catch {
    return [];
  }
}

function writeLocal(entries: DiagnosticEntry[]) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(-MAX_ENTRIES))); } catch {}
}

export function setDiagnosticContext(context: Record<string, unknown>) {
  currentContext = { ...currentContext, ...context };
}

export function recordDiagnosticEvent(source: string, context?: Record<string, unknown>) {
  const entry: DiagnosticEntry = {
    timestamp: new Date().toISOString(),
    source,
    message: 'Diagnostic breadcrumb',
    context: { ...currentContext, ...(context ?? {}) },
  };
  const entries = readLocal();
  entries.push(entry);
  writeLocal(entries);
  // Also persist in the native log when the bridge is available. The local
  // write above is synchronous, so it survives an abrupt process termination.
  void invoke('write_diagnostic_log', { payload: JSON.stringify(entry) }).catch(() => {});
}

export async function reportDiagnostic(source: string, error: unknown, context?: Record<string, unknown>) {
  const details = stringifyError(error);
  const entry: DiagnosticEntry = {
    timestamp: new Date().toISOString(),
    source,
    message: details.message.slice(0, 4000),
    stack: details.stack?.slice(0, 12000),
    context: { ...currentContext, ...(context ?? {}) },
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

export async function getDiagnosticReport() {
  const entries = readLocal();
  let version = 'unknown';
  try { version = await getVersion(); } catch {}
  const nativeLog = await readNativeLog();
  const previousCrashDetected = nativeLog.includes('rust.panic')
    || nativeLog.includes('app.previous_session_unclean')
    || entries.some(item =>
      item.source === 'react.error-boundary' || item.source === 'window.error' || item.source === 'unhandledrejection'
    );

  const report = {
    previousCrashDetected,
    product: 'Liba Bilancia',
    appVersion: version,
    generatedAt: new Date().toISOString(),
    userAgent: navigator.userAgent,
    online: navigator.onLine,
    context: currentContext,
    recentFrontendEvents: entries.slice(-30),
    nativeLog: nativeLog.slice(-50000),
  };

  return { previousCrashDetected, text: JSON.stringify(report, null, 2) };
}

export async function clearDiagnostics() {
  try { localStorage.removeItem(STORAGE_KEY); } catch {}
  try { await invoke('clear_diagnostic_log'); } catch {}
  currentContext = {};
}
