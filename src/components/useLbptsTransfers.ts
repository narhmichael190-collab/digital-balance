import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase, fetchLbptsTransferNotifications, type LbptsTransfer, type LbptsTransferNotification } from '../lib/supabase';

// Full permanent history, read in pages so older records are never cut off.
async function fetchHistory(userId: string): Promise<LbptsTransfer[]> {
  if (!supabase) return [];
  const rows: Omit<LbptsTransfer, 'sender_name' | 'recipient_name'>[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await supabase.from('lbpts_transfers')
      .select('id,sender_id,recipient_id,amount,status,season_points_awarded,created_at,expires_at')
      .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
      .order('created_at', { ascending: false }).order('id').range(from, from + 499);
    if (error) throw error;
    rows.push(...((data ?? []) as typeof rows));
    if ((data?.length ?? 0) < 500) break;
  }
  const ids = [...new Set(rows.flatMap(row => [row.sender_id, row.recipient_id]))];
  const names = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from('profiles').select('id,username,display_name').in('id', ids.slice(i, i + 100));
    if (error) throw error;
    data?.forEach(p => names.set(p.id, p.display_name || p.username || 'Liba Bilancia user'));
  }
  return rows.map(row => ({ ...row, sender_name: names.get(row.sender_id) ?? 'Liba Bilancia user', recipient_name: names.get(row.recipient_id) ?? 'Liba Bilancia user' }));
}

export function useLbptsTransfers(userId: string, onChanged: () => unknown) {
  const [transfers, setTransfers] = useState<LbptsTransfer[]>([]);
  const [notes, setNotes] = useState<LbptsTransferNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const running = useRef<{ userId: string; again: boolean; promise: Promise<void> } | null>(null);
  const signature = useRef<string | null>(null);
  const changed = useRef(onChanged);
  changed.current = onChanged;

  // One request at a time. Events arriving meanwhile cause exactly one more pass.
  const refresh = useCallback((): Promise<void> => {
    const existing = running.current;
    if (existing?.userId === userId) {
      existing.again = true;
      return existing.promise;
    }

    const task = { userId, again: false, promise: Promise.resolve() };
    running.current = task;
    task.promise = (async () => {
      do {
        task.again = false;
        try {
          const [rows, nextNotes] = await Promise.all([fetchHistory(userId), fetchLbptsTransferNotifications()]);
          // Ignore results from an account that has since signed out or changed.
          if (running.current !== task) break;
          setTransfers(rows);
          setNotes(nextNotes);
          setError('');
          const next = rows.map(r => r.id + r.status).join();
          // Someone else's action or an expiry also changes balances on the leaderboard.
          if (signature.current !== null && signature.current !== next) void changed.current();
          signature.current = next;
        } catch (reason) {
          if (running.current !== task) break;
          console.warn('LBPTS activity unavailable:', reason);
          setError('Could not load transfer activity. It will retry automatically.');
        }
      } while (task.again && running.current === task);

      if (running.current === task) {
        setLoading(false);
        running.current = null;
      }
    })();
    return task.promise;
  }, [userId]);

  useEffect(() => {
    signature.current = null;
    setTransfers([]);
    setNotes([]);
    setLoading(true);
    setError('');
    void refresh();
    const visible = () => { if (document.visibilityState === 'visible') void refresh(); };
    const timer = window.setInterval(visible, 60_000);
    window.addEventListener('online', visible);
    window.addEventListener('focus', visible);
    document.addEventListener('visibilitychange', visible);
    const on = (table: string, column: string) => [
      'postgres_changes' as const, { event: '*' as const, schema: 'public', table, filter: `${column}=eq.${userId}` }, () => void refresh(),
    ] as const;
    const channel = supabase?.channel(`lbpts:${userId}:${Math.random().toString(36).slice(2)}`)
      .on(...on('lbpts_transfers', 'sender_id'))
      .on(...on('lbpts_transfers', 'recipient_id'))
      .on(...on('lbpts_transfer_notifications', 'user_id'))
      // Also fires after a reconnect, which picks up anything missed while offline.
      .subscribe(status => { if (status === 'SUBSCRIBED') void refresh(); });
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', visible);
      window.removeEventListener('focus', visible);
      document.removeEventListener('visibilitychange', visible);
      if (channel) void supabase?.removeChannel(channel);
    };
  }, [userId, refresh]);

  return { transfers, notes, loading, error, refresh };
}
