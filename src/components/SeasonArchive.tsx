import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../lib/supabase';
import './SeasonArchive.css';

type Row = { season_id: string; season_name: string; goal: number; points: number; rank: number; players: number; seen: boolean };
type List = { status: 'loading' | 'signed-out' | 'error' } | { status: 'ready'; rows: Row[] };

// SeasonPage lives in App.tsx. This keeps a host element between its first and second cards,
// including when the page swaps from one season's cards to the next.
function useSeasonSlot() {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const host = document.createElement('div');
    host.className = 'sa-slot';
    const place = () => {
      const card = document.querySelector('.season-page > .season-progress-card');
      if (card && card.previousElementSibling !== host) card.before(host);
    };
    place();
    const observer = new MutationObserver(place);
    observer.observe(document.querySelector('.app-shell') ?? document.body, { childList: true, subtree: true });
    setSlot(host);
    return () => { observer.disconnect(); host.remove(); };
  }, []);
  return slot;
}

function seasonHeading(row: Row) {
  const match = row.season_id.match(/^season-(\\d+)-/i);
  if (match) return `Season ${Number(match[1])} Wrapped`;
  if (row.season_id.startsWith('qa-')) return 'Wrapped Preview';
  return `${row.season_name} Wrapped`;
}

// onPlay opens that season's Wrapped and resolves false if it is not ready.
export default function SeasonArchive({ onPlay }: { onPlay: (seasonId: string) => Promise<boolean> }) {
  const slot = useSeasonSlot();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<List>({ status: 'loading' });
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const tab = useRef<HTMLButtonElement>(null);

  const fetchRows = async () => {
    setList({ status: 'loading' }); setProblem('');
    try {
      const session = supabase ? (await supabase.auth.getSession()).data.session : null;
      if (!supabase || !session) { setList({ status: 'signed-out' }); return; }
      const { data, error } = await supabase.rpc('list_season_wrapped_archive');
      if (error) throw error;
      setList({ status: 'ready', rows: (data ?? []) as Row[] });
    } catch (error) {
      console.warn('Season archive unavailable:', error);
      setList({ status: 'error' });
    }
  };
  const close = () => { setOpen(false); tab.current?.focus(); };
  const play = async (id: string) => {
    setBusy(id); setProblem('');
    try {
      if (!(await onPlay(id))) setProblem('That Wrapped is not ready yet.');
    } catch (error) {
      console.warn('Wrapped unavailable:', error);
      setProblem('Could not load that Wrapped. Check your connection and try again.');
    }
    setBusy('');
  };

  return <>
    {slot && createPortal(
      <button ref={tab} className="sa-tab" aria-label="Season Archive" aria-haspopup="dialog" onClick={() => { setOpen(true); void fetchRows(); }}>
        <span className="sa-spine" aria-hidden="true">Archive</span>
        <span className="sa-label" aria-hidden="true"><i>✦</i>Season Archive</span>
      </button>, slot)}
    {open && createPortal(
      <div className="sa-veil" onClick={e => { if (e.target === e.currentTarget) close(); }}>
        <div className="sa-panel" role="dialog" aria-modal="true" aria-label="Season Archive" onKeyDown={e => {
          if (e.key === 'Escape') close();
          if (e.key !== 'Tab') return;
          const all = e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([disabled])');
          const first = all[0], last = all[all.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }}>
          <button className="sa-back" autoFocus onClick={close}>← Back to Season</button>
          <span className="sa-kicker">LIBA BILANCIA</span>
          <h2>Season Archive</h2>
          <p className="sa-intro">Every finished season, ready to relive.</p>
          {list.status === 'loading' && <p className="sa-state" role="status">Gathering your seasons…</p>}
          {list.status === 'signed-out' && <p className="sa-state">Sign in to see your seasons.</p>}
          {list.status === 'error' && <div className="sa-state" role="alert"><p>Your archive could not be loaded.</p><button onClick={() => void fetchRows()}>Try again</button></div>}
          {list.status === 'ready' && !list.rows.length && <p className="sa-state">No finished seasons yet. Your first Wrapped will appear here once a season is finalised.</p>}
          {problem && <p className="sa-state" role="alert">{problem}</p>}
          {list.status === 'ready' && !!list.rows.length && <div className="sa-collection">
            <div className="sa-collection-head"><span>YOUR SEASONS</span><span>{list.rows.length} {list.rows.length === 1 ? 'STORY' : 'STORIES'}</span></div>
            <div className="sa-grid">{list.rows.map((row, index) =>
              <article key={row.season_id} className="sa-card" style={{ '--sa-index': index } as React.CSSProperties}>
                <div className="sa-card-top">
                  <div className="sa-card-heading">
                    <span className="sa-season-number">{seasonHeading(row)}</span>
                    <h3>{row.season_name}</h3>
                  </div>
                  <span className={`sa-status ${row.seen ? 'is-viewed' : 'is-new'}`}><i aria-hidden="true">{row.seen ? '✓' : '✦'}</i>{row.seen ? 'Viewed' : 'New'}</span>
                </div>
                <div className="sa-card-bottom">
                  <div className="sa-card-stats">
                    <strong>{row.points.toLocaleString()}<small> points</small></strong>
                    <p>Rank <b>#{row.rank}</b> of {row.players}{row.points >= row.goal ? <span className="sa-goal"> · Goal reached</span> : null}</p>
                  </div>
                  <button disabled={Boolean(busy)} onClick={() => void play(row.season_id)}>{busy === row.season_id ? 'Opening…' : row.seen ? '↻ Replay' : 'View Wrapped →'}</button>
                </div>
              </article>)}
            </div>
            <p className="sa-footnote">Every season stays here. Scroll back anytime to relive the journey.</p>
          </div>}
        </div>
      </div>, document.body)}
  </>;
}
