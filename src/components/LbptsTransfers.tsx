import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { cancelLbptsTransfer, createLbptsTransfer, markLbptsTransferNotificationRead, respondLbptsTransfer, searchLbptsRecipients, type LbptsRecipient, type LbptsTransfer } from '../lib/supabase';
import { useLbptsTransfers } from './useLbptsTransfers';
import './LbptsTransfers.css';

const STATUSES = ['all', 'pending', 'accepted', 'declined', 'cancelled', 'expired'] as const;
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const nameOf = (p: LbptsRecipient) => p.display_name || p.username || 'Liba Bilancia user';
const message = (reason: unknown) => (reason as { message?: string })?.message || 'Something went wrong. Please try again.';
type Act = (kind: 'accept' | 'decline' | 'cancel', id: string) => void;

function Row({ item, userId, busy, act, highlighted }: { item: LbptsTransfer; userId: string; busy: boolean; act: Act; highlighted?: boolean }) {
  const incoming = item.recipient_id === userId;
  const who = incoming ? item.sender_name : item.recipient_name;
  return <li id={`lx-transfer-${item.id}`} className={`lx-row ${incoming ? 'is-in' : 'is-out'} ${highlighted ? 'is-highlighted' : ''}`}>
    <span className="lx-arrow" aria-hidden="true">{incoming ? '↓' : '↑'}</span>
    <div className="lx-who"><strong>{incoming ? 'From' : 'To'} {who}</strong>
      <small>{when(item.created_at)}{item.status === 'pending' ? ` · expires ${when(item.expires_at)}` : ''}</small></div>
    <div className="lx-sum"><strong>{incoming ? '+' : '−'}{item.amount.toLocaleString()} <i>LBPTS</i></strong>
      <span className={`lx-badge is-${item.status}`}>{item.status}</span>
      {item.season_points_awarded > 0 && <small>+{item.season_points_awarded} Season Score</small>}</div>
    {item.status === 'pending' && <div className="lx-actions">
      {incoming ? <>
        <button className="lx-main" disabled={busy} onClick={() => act('accept', item.id)}>Accept</button>
        <button disabled={busy} onClick={() => act('decline', item.id)}>Decline</button>
      </> : <button disabled={busy} onClick={() => act('cancel', item.id)}>Cancel request</button>}
    </div>}
  </li>;
}

export default function LbptsTransfers({ userId, onChanged, openTransferId, onTransferOpened }: { userId: string; onChanged: () => unknown; openTransferId: string | null; onTransferOpened: () => void }) {
  const { transfers, notes, loading, error, refresh } = useLbptsTransfers(userId, onChanged);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<LbptsRecipient[] | null>(null);
  const [person, setPerson] = useState<LbptsRecipient | null>(null);
  const [amount, setAmount] = useState('50');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ bad?: boolean; text: string } | null>(null);
  const [all, setAll] = useState(false);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<(typeof STATUSES)[number]>('all');
  const [highlightTransferId, setHighlightTransferId] = useState<string | null>(null);

  useEffect(() => {
    if (!openTransferId) return;
    setAll(true);
    setStatus('all');
    setSearch('');
    setHighlightTransferId(openTransferId);
    onTransferOpened();
  }, [openTransferId]);

  useEffect(() => {
    if (!all || !highlightTransferId) return;
    const timer = window.setTimeout(() => {
      document.getElementById(`lx-transfer-${highlightTransferId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [all, highlightTransferId, transfers]);

  useEffect(() => {
    const text = query.trim();
    setResults(null);
    if (text.length < 2) return;
    let active = true;
    const timer = window.setTimeout(() => {
      searchLbptsRecipients(text).then(rows => { if (active) setResults(rows); })
        .catch(reason => { if (active) setFeedback({ bad: true, text: message(reason) }); });
    }, 300);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query]);

  // For display only; the server enforces both limits.
  const today = new Date().toISOString().slice(0, 10);
  const sent = transfers.filter(t => t.sender_id === userId && (t.status === 'pending' || t.status === 'accepted') && new Date(t.created_at).toISOString().slice(0, 10) === today)
    .reduce((sum, t) => sum + t.amount, 0);
  const left = Math.max(0, 400 - sent);
  const pending = transfers.filter(t => t.sender_id === userId && t.status === 'pending').length;
  const value = Number(amount);
  const problem = pending >= 3 ? 'You have 3 requests pending. Wait for a reply or cancel one.'
    : !/^\d+$/.test(amount) || value < 1 ? 'Enter a whole number of LBPTS.'
    : value > left ? `You can send ${left} more today.` : '';

  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true); setFeedback(null);
    try { await work(); setFeedback({ text: done }); }
    catch (reason) { setFeedback({ bad: true, text: message(reason) }); }
    await Promise.all([refresh(), Promise.resolve(onChanged())]).catch(() => {});
    setBusy(false);
  };
  const send = () => {
    if (!person || problem) return;
    void run(async () => { await createLbptsTransfer(person.user_id, value); setPerson(null); setQuery(''); },
      `Request sent to ${nameOf(person)}. ${value} LBPTS are reserved until they respond.`);
  };
  const act: Act = (kind, id) => void run(
    () => (kind === 'cancel' ? cancelLbptsTransfer(id) : respondLbptsTransfer(id, kind === 'accept')),
    kind === 'accept' ? 'Accepted. The LBPTS are now yours.' : kind === 'decline' ? 'Declined. The sender has been refunded.' : 'Cancelled. Your LBPTS are back.');

  const waiting = transfers.slice(3).filter(t => t.status === 'pending' && t.recipient_id === userId).length;
  const needle = search.trim().toLowerCase();
  const shown = transfers.filter(t => (status === 'all' || t.status === status)
    && (!needle || `${t.sender_id === userId ? t.recipient_name : t.sender_name} ${t.amount} ${t.status} ${when(t.created_at)}`.toLowerCase().includes(needle)));
  const list = (items: LbptsTransfer[]) => <ul className="lx-list">{items.map(t => <Row key={t.id} item={t} userId={userId} busy={busy} act={act} highlighted={t.id === highlightTransferId} />)}</ul>;
  const feedbackLine = <>
    {feedback && <p className={feedback.bad ? 'lx-note is-bad' : 'lx-note'} role={feedback.bad ? 'alert' : 'status'}>{feedback.text}</p>}
    {error && <p className="lx-note is-bad" role="alert">{error}</p>}
  </>;

  return <section className="panel lx" aria-labelledby="lx-title">
    <header className="lx-head">
      <div><span className="section-label">LBPTS TRANSFERS</span><h3 id="lx-title">Share the points</h3></div>
      <div className="lx-limits"><span><b>{left}</b> of 400 left today</span><span><b>{pending}</b> of 3 pending</span></div>
    </header>

    <div className="lx-send">
      <div className="lx-picker">
        {person ? <div className="lx-chosen"><span className="lx-avatar">{nameOf(person)[0].toUpperCase()}</span>
          <div><strong>{nameOf(person)}{person.is_verified ? ' ✓' : ''}</strong><small>{person.username ? `@${person.username}` : 'Member'} · selected</small></div>
          <button onClick={() => setPerson(null)}>Change</button></div>
          : <label>Send to<input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search by username or name" autoComplete="off" /></label>}
        {!person && query.trim().length >= 2 && <ul className="lx-results">
          {results === null ? <li role="status">Searching…</li> : !results.length ? <li>No members found.</li>
            : results.map(p => <li key={p.user_id}><button onClick={() => setPerson(p)}><span className="lx-avatar">{nameOf(p)[0].toUpperCase()}</span>{nameOf(p)}{p.is_verified ? ' ✓' : ''}<small>{p.username ? `@${p.username}` : ''}</small></button></li>)}
        </ul>}
      </div>
      <div className="lx-amount">
        <label>Amount<input inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value)} aria-describedby="lx-hint" /></label>
        <div>{[10, 50, 100].map(n => <button key={n} aria-pressed={value === n} onClick={() => setAmount(String(n))}>{n}</button>)}</div>
      </div>
      <button className="lx-main lx-go" disabled={busy || !person || Boolean(problem)} onClick={send}>{busy ? 'Working…' : `Send ${!problem ? value : ''} LBPTS`}</button>
    </div>
    <p id="lx-hint" className="lx-hint">{problem || 'Received LBPTS can be passed on, but they never earn Season Score again.'}</p>
    {!all && feedbackLine}

    {notes.length > 0 && <ul className="lx-notes" aria-label="Transfer notifications">{notes.slice(0, 3).map(n =>
      <li key={n.id} className={n.read_at ? '' : 'is-unread'}><div><strong>{n.title}</strong><small>{n.body}</small></div>
        {!n.read_at && <button onClick={() => void markLbptsTransferNotificationRead(n.id).then(refresh).catch(reason => setFeedback({ bad: true, text: message(reason) }))}>Mark read</button>}</li>)}
    </ul>}

    <div className="lx-recent"><h4>Recent activity</h4>{transfers.length > 0 && <button onClick={() => setAll(true)}>View all →</button>}</div>
    {loading ? <p className="lx-empty" role="status">Loading transfers…</p> : transfers.length ? list(transfers.slice(0, 3)) : <p className="lx-empty">No transfers yet. Your first one will appear here.</p>}
    {waiting > 0 && <button className="lx-waiting" onClick={() => { setStatus('pending'); setAll(true); }}>{waiting} older request{waiting === 1 ? ' needs' : 's need'} your response →</button>}

    {all && createPortal(<div className="lx-veil" onClick={e => { if (e.target === e.currentTarget) setAll(false); }}>
      <div className="lx-dialog" role="dialog" aria-modal="true" aria-label="Transfer history" onKeyDown={e => { if (e.key === 'Escape') setAll(false); }}>
        <header className="lx-head"><div><span className="section-label">LBPTS</span><h3>Transfer history</h3></div><button autoFocus onClick={() => setAll(false)}>← Leaderboard</button></header>
        <input type="search" aria-label="Search transfers" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, amount or date" />
        <div className="lx-filters">{STATUSES.map(s => <button key={s} aria-pressed={status === s} onClick={() => setStatus(s)}>{s}</button>)}</div>
        {feedbackLine}
        {loading ? <p className="lx-empty" role="status">Loading transfers…</p> : shown.length ? list(shown) : <p className="lx-empty">Nothing matches that search or filter.</p>}
      </div>
    </div>, document.body)}
  </section>;
}
