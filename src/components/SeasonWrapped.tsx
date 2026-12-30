import { Component, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { supabase } from '../lib/supabase';
import { getTrackerData } from '../lib/tauri';
import { buildSeasonSummary } from '../lib/seasonSummary';
import SeasonArchive from './SeasonArchive';
import './SeasonWrapped.css';

type Wrapped = {
  season_id: string; season_name: string;
  ready: boolean; goal: number; points: number | null; rank: number | null; players: number | null;
  reward_claimed: boolean | null; seen: boolean; wellbeing_breaks: number; synced_sessions: number;
  transition_gift: { eligible: boolean; coins: number; leaderboard_points: number; delivered: boolean };
  focus: { sessions: number; casual: number; smart: number; deep: number; active_days: number; best_day_minutes: number; longest_streak: number };
};
type Slide = { kind: 'intro' | 'journey' | 'focus' | 'rhythm' | 'standing' | 'gift' | 'next'; kicker: string; big: string; title: string; lines: string[]; count?: number; viz?: ReactNode };

// Development builds only: Ctrl+Shift+W shows the story with made-up numbers.
const SAMPLE: Wrapped = { season_id: 'season-01-first-light', season_name: 'First Light', ready: true, goal: 6000, points: 3450, rank: 4, players: 22, reward_claimed: false, seen: false, wellbeing_breaks: 11, synced_sessions: 38,
  transition_gift: { eligible: true, coins: 750, leaderboard_points: 75, delivered: true },
  focus: { sessions: 38, casual: 240, smart: 610, deep: 420, active_days: 17, best_day_minutes: 185, longest_streak: 6 } };

const time = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);
const many = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

function deviceId() {
  const key = 'liba-bilancia-device-id';
  let id = localStorage.getItem(key);
  if (!id) { id = crypto.randomUUID(); localStorage.setItem(key, id); }
  return id;
}

async function load(seasonId = 'season-01-first-light'): Promise<{ userId: string; data: Wrapped; summaryWarning: string | null } | null> {
  if (!supabase) return null;
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return null;
  const [tracker, wellbeing] = await Promise.all([getTrackerData(), invoke<{ completedAt: string }[]>('get_wellbeing_records')]);
  let summaryWarning: string | null = null;
  // Postgres intervals may arrive as "72:00:00" or "3 days 00:00:00".
  // Parse the configured grace per season instead of hardcoding its duration.
  const intervalMilliseconds = (value: string) => {
    const text = value.trim();
    const clock = text.match(/(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/);
    const days = text.match(/(-?\d+(?:\.\d+)?)\s+days?/i);
    const hours = text.match(/(-?\d+(?:\.\d+)?)\s+hours?/i);
    const minutes = text.match(/(-?\d+(?:\.\d+)?)\s+minutes?/i);
    const seconds = text.match(/(-?\d+(?:\.\d+)?)\s+seconds?/i);
    return (Number(days?.[1] ?? 0) * 86400
      + Number(hours?.[1] ?? 0) * 3600
      + Number(minutes?.[1] ?? 0) * 60
      + Number(seconds?.[1] ?? 0)
      + (clock ? Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]) : 0)) * 1000;
  };
  // Submit to every season still inside its own sync-grace window. This matters
  // when a new season starts before the previous season's grace period expires.
  const { data: seasons, error: seasonError } = await supabase
    .from('seasons').select('id,starts_at,ends_at,sync_grace')
    .lte('starts_at', new Date().toISOString())
    .order('starts_at', { ascending: false });
  if (seasonError) throw seasonError;
  const now = Date.now();
  for (const season of seasons ?? []) {
    const graceDeadline = Date.parse(season.ends_at) + intervalMilliseconds(season.sync_grace);
    if (!Number.isFinite(graceDeadline) || now > graceDeadline) continue;
    const summary = buildSeasonSummary(tracker.focus_sessions, wellbeing, season.starts_at, season.ends_at);
    if (!Object.keys(summary.days).length && !summary.wellbeingBreaks) continue;
    const { data: accepted, error } = await supabase.rpc('submit_season_summary', {
      p_season_id: season.id, p_device_id: deviceId(), p_days: summary.days, p_wellbeing: summary.wellbeingBreaks
    });
    if (error) throw error;
    if (accepted === false) {
      summaryWarning = 'This device’s activity summary is already linked to another account. Focus and Wellbeing totals from this device were not included. Your server-recorded Season Points and ranking are unaffected.';
    }
  }
  if (seasonId === 'season-01-first-light') {
    const { data: gift, error: giftError } = await supabase.rpc('get_season_transition_gift');
    if (giftError) throw giftError;
    if (gift?.eligible && !gift?.delivered) window.dispatchEvent(new Event('season-transition-gift-created'));
  }
  const { data, error } = await supabase.rpc('get_season_wrapped', { p_season_id: seasonId });
  if (error) throw error;
  return { userId: session.user.id, data: data as Wrapped, summaryWarning };
}

function slidesFor(d: Wrapped): Slide[] {
  const f = d.focus, minutes = f.casual + f.smart + f.deep, points = d.points ?? 0, reached = points >= d.goal;
  const mode = [['Casual', f.casual], ['Smart', f.smart], ['Deep Focus', f.deep]].sort((a, b) => Number(b[1]) - Number(a[1]))[0][0];
  const isFirstLight = d.season_id === 'season-01-first-light';
  const slides: Slide[] = [{ kind: 'intro', kicker: 'LIBA BILANCIA PRESENTS', big: isFirstLight ? '01' : '✦', title: `Your ${d.season_name} Wrapped`, lines: ['Your journey. Your progress. Your season.'] }];
  if (d.points != null) slides.push({ kind: 'journey', kicker: 'YOUR JOURNEY', big: points.toLocaleString(), count: points, title: 'Season Points',
    viz: <div className="wr-goal" aria-hidden="true"><i style={{ width: `${Math.min(100, points / d.goal * 100)}%` }} /></div>,
    lines: [`${Math.min(100, Math.floor(points / d.goal * 100))}% of the ${d.goal.toLocaleString()} target`, reached ? `You reached it. ${d.season_name} is complete.` : 'Every one of them was earned.'] });
  if (f.sessions) slides.push({ kind: 'focus', kicker: 'YOUR FOCUS', big: time(minutes), title: 'spent in Focus',
    viz: <div className="wr-modes">{([['Casual', f.casual], ['Smart', f.smart], ['Deep Focus', f.deep]] as const).map(([name, m]) =>
      <div key={name}><em>{name}</em><span><i style={{ width: `${minutes ? m / minutes * 100 : 0}%` }} /></span><b>{time(m)}</b></div>)}</div>,
    lines: [many(f.sessions, 'session'), `You leaned on ${mode} mode`] });
  if (f.sessions) slides.push({ kind: 'rhythm', kicker: 'YOUR RHYTHM', big: String(f.longest_streak), title: f.longest_streak === 1 ? 'day best streak' : 'days in a row at your best',
    lines: [many(f.active_days, 'active day'), `Biggest day: ${time(f.best_day_minutes)}`, ...(d.wellbeing_breaks ? [many(d.wellbeing_breaks, 'Wellbeing break')] : [])] });
  if (d.rank != null) slides.push({ kind: 'standing', kicker: 'YOUR STANDING', big: `#${d.rank}`, title: `of ${many(d.players ?? 0, 'player')}`, lines: [`Final ${d.season_name} ranking`] });
  if (isFirstLight) {
    const gift = d.transition_gift;
    slides.push({ kind: 'gift', kicker: 'YOUR FIRST LIGHT', big: '✦',
      title: gift?.delivered ? 'Your First Light gift is yours' : gift?.eligible ? 'Your First Light gift is ready' : 'Thank you for being here',
      lines: gift?.eligible
        ? [`${gift.coins.toLocaleString()} Balance Coins + ${gift.leaderboard_points.toLocaleString()} LBPTS`,
            gift.delivered ? 'Your progress-based season gift has been delivered.' : 'Your gift is being securely delivered.']
        : ['You were part of the very first season.', 'Your final progress did not reach the gift threshold.'] });
  }
  slides.push({ kind: 'next', kicker: `${d.season_name.toUpperCase()} COMPLETE`, big: '✦', title: 'Your next chapter is ready', lines: ['Thank you for being part of this season.', 'Your next chapter will be revealed when it begins.'] });
  return slides;
}

// Only the four season figures below ever appear on the card; empty ones are left off.
function drawCard(d: Wrapped) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080; canvas.height = 1350;
  const c = canvas.getContext('2d');
  if (!c) return null;
  const sky = c.createLinearGradient(0, 0, 0, 1350);
  sky.addColorStop(0, '#080b11'); sky.addColorStop(0.45, '#27306b'); sky.addColorStop(0.75, '#8a477f'); sky.addColorStop(1, '#f49a6c');
  c.fillStyle = sky; c.fillRect(0, 0, 1080, 1350);
  c.fillStyle = '#ffd98a14';
  for (let ray = 0; ray < 12; ray++) { c.beginPath(); c.moveTo(540, 1350); c.arc(540, 1350, 1100, Math.PI * (1 + ray / 12), Math.PI * (1 + (ray + 0.5) / 12)); c.fill(); }
  c.fillStyle = '#ffd98a'; c.beginPath(); c.arc(540, 1350, 190, 0, Math.PI * 2); c.fill();
  c.textAlign = 'center';
  const write = (text: string, x: number, y: number, size: number, color = '#fff') => { c.fillStyle = color; c.font = `800 ${size}px "Open Sans", "Segoe UI", sans-serif`; c.fillText(text, x, y); };
  write('LIBA BILANCIA', 540, 120, 32, '#9cc7ff'); write('SEASON WRAPPED', 540, 240, 92); write(`${d.season_name.toUpperCase()}  ·  WRAPPED`, 540, 305, 34, '#ffd98a');
  const f = d.focus, minutes = f.casual + f.smart + f.deep;
  const stats: [string, string][] = [];
  if (d.points != null) stats.push([d.points.toLocaleString(), 'season points']);
  if (minutes) stats.push([time(minutes), 'in Focus']);
  if (f.active_days) stats.push([String(f.active_days), f.active_days === 1 ? 'active day' : 'active days']);
  if (f.longest_streak) stats.push([String(f.longest_streak), 'day best streak']);
  stats.forEach(([value, label], i) => {
    const alone = i === stats.length - 1 && i % 2 === 0, x = alone ? 70 : 70 + (i % 2) * 480, y = 380 + Math.floor(i / 2) * 270, w = alone ? 940 : 460;
    c.fillStyle = '#ffffff1a'; c.beginPath(); c.roundRect(x, y, w, 250, 36); c.fill();
    write(value, x + w / 2, y + 135, 82); write(label, x + w / 2, y + 200, 30, '#e8eef7cc');
  });
  if (d.points != null) write(`${Math.min(100, Math.floor(d.points / d.goal * 100))}% of the ${d.goal.toLocaleString()} point target`, 540, 1010, 34);
  return canvas;
}

async function saveCard(d: Wrapped) {
  const canvas = drawCard(d);
  if (!canvas) throw new Error('No canvas');
  const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/png'));
  if (!blob) throw new Error('No image');
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}

// Counts up to the figure; shows it at once when reduced motion is preferred.
function CountUp({ to }: { to: number }) {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [value, setValue] = useState(still ? to : 0);
  useEffect(() => {
    if (still) { setValue(to); return; }
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min(1, Math.max(0, now - start) / 1100);
      setValue(Math.round(to * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [to, still]);
  return <>{value.toLocaleString()}</>;
}

function Story({ showArchive }: { showArchive: boolean }) {
  const [result, setResult] = useState<{ userId: string; data: Wrapped; summaryWarning: string | null } | null>(null);
  const [preview, setPreview] = useState(false);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [note, setNote] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstFocusRef = useRef<HTMLButtonElement>(null);
  // A season without a final result comes back as { ready: false } with no statistics.
  const data = preview ? SAMPLE : result?.data.ready ? result.data : undefined;

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const next = await load();
        if (!alive || !next) return;
        const { data: rows, error: archiveError } = await supabase!.rpc('list_season_wrapped_archive');
        if (archiveError) throw archiveError;
        if (!alive) return;
        // The Season page reads this flag, so a Wrapped already viewed elsewhere counts here too.
        for (const item of (rows ?? []) as { season_id: string; seen: boolean }[]) {
          if (!item.seen) continue;
          localStorage.setItem(`liba-wrapped-seen:${next.userId}:${item.season_id}`, '1');
          window.dispatchEvent(new CustomEvent('season-wrapped-viewed', { detail: { userId: next.userId, seasonId: item.season_id } }));
        }
        const unseen = (rows ?? []).find((item: {season_id:string;seen:boolean;points:number}) =>
          !item.seen && !localStorage.getItem(`liba-wrapped-seen:${next.userId}:${item.season_id}`));
        const selected = unseen ? await load(unseen.season_id) : next;
        if (!alive) return;
        setResult(selected);
        const d = selected?.data;
        if (selected && d?.ready && !d.seen && (d.points != null || d.focus.sessions > 0)
          && !localStorage.getItem(`liba-wrapped-seen:${selected.userId}:${d.season_id}`)) {
          setIndex(0); setOpen(true);
        }
      } catch (error) {
        console.warn('Season Wrapped is not available yet:', error);
      }
    };
    void refresh();
    const auth = supabase?.auth.onAuthStateChange(event => {
      if (event === 'SIGNED_OUT') { setResult(null); setOpen(false); }
      if (event === 'SIGNED_IN') window.setTimeout(refresh, 0);
    });
    window.addEventListener('online', refresh);
    window.addEventListener('season-reward-grant-updated', refresh);
    return () => {
      alive = false;
      auth?.data.subscription.unsubscribe();
      window.removeEventListener('online', refresh);
      window.removeEventListener('season-reward-grant-updated', refresh);
    };
  }, []);

  const slides = data ? slidesFor(data) : [];
  const last = slides.length - 1;
  const close = () => {
    setOpen(false);
    if (!preview && result) {
      localStorage.setItem(`liba-wrapped-seen:${result.userId}:${result.data.season_id}`, '1');
      window.dispatchEvent(new CustomEvent('season-wrapped-viewed', { detail: { userId: result.userId, seasonId: result.data.season_id } }));
      void supabase?.rpc('mark_season_wrapped_seen', { p_season_id: result.data.season_id }).then(({ error }) => { if (error) console.warn(error); });
    }
    setPreview(false);
  };

  // Put focus inside the story when it opens, keep keyboard navigation inside,
  // and return focus to the control that opened it when it closes.
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => firstFocusRef.current?.focus());
    return () => {
      cancelAnimationFrame(frame);
      if (previous?.isConnected) previous.focus();
    };
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (import.meta.env.DEV && e.ctrlKey && e.shiftKey && e.code === 'KeyW') { setPreview(true); setIndex(0); setOpen(true); return; }
      if (!open) return;
      if (e.key === 'ArrowRight') setIndex(i => Math.min(last, i + 1));
      if (e.key === 'ArrowLeft') setIndex(i => Math.max(0, i - 1));
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const slide = slides[Math.min(index, last)];
  if (!open || !data || !slide) {
    if (!showArchive) return null;
    return <SeasonArchive onPlay={async id => {
      const selected = await load(id);
      if (!selected?.data.ready) return false;
      setResult(selected); setPreview(false); setIndex(0); setNote(''); setOpen(true);
      return true;
    }} />;
  }
  return <div ref={dialogRef} className="wr" role="dialog" aria-modal="true" aria-label={`${data.season_name} Wrapped`} style={{ '--dawn': index / Math.max(1, last) } as CSSProperties}
    onKeyDown={e => {
      if (e.key !== 'Tab') return;
      const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([disabled])');
      const first = buttons[0], final = buttons[buttons.length - 1];
      if (!first || !final) return;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); final.focus(); }
      else if (!e.shiftKey && document.activeElement === final) { e.preventDefault(); first.focus(); }
    }}>
    <div className="wr-dawn" aria-hidden="true" /><div className="wr-stars" aria-hidden="true" />
    <div className="wr-bars">{slides.map((_, i) => <i key={i} className={i <= index ? 'is-on' : ''} />)}</div>
    <button ref={firstFocusRef} className="wr-skip" onClick={close}>{index === last ? 'Close' : 'Skip'}</button>
    <div className="wr-sun" style={{ bottom: `${-28 + (index / Math.max(1, last)) * 22}vmin` }} aria-hidden="true" />
    <div className="wr-hills" aria-hidden="true" />
    <section className="wr-slide" data-kind={slide.kind} key={index}>
      <span>{slide.kicker}</span><strong>{slide.count != null ? <CountUp to={slide.count} /> : slide.big}</strong><h2>{slide.title}</h2>
      {slide.viz}
      {slide.lines.map(line => <p key={line}>{line}</p>)}
      {!preview && index === 0 && result?.summaryWarning && <p className="wr-warning" role="status">{result.summaryWarning}</p>}
      {preview && <p><em>Preview with sample numbers</em></p>}
      {index === last && <div className="wr-card" role="img" aria-label="Preview of your share card" ref={node => { const card = node && drawCard(data); if (card) node.replaceChildren(card); }} />}
      {index === last && <button onClick={() => void saveCard(data).then(() => setNote('Card copied. Paste it anywhere.'), () => setNote('Could not copy the card.'))}>Copy my share card</button>}
      {index === last && note && <p role="status">{note}</p>}
    </section>
    <nav className="wr-nav">
      <button onClick={() => setIndex(index - 1)} disabled={index === 0}>Back</button>
      <button onClick={() => (index === last ? close() : setIndex(index + 1))}>{index === last ? 'Done' : 'Next'}</button>
    </nav>
  </div>;
}

// A problem in Wrapped must never take the rest of the app down.
export default class SeasonWrapped extends Component<{ showArchive?: boolean }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render(): ReactNode { return this.state.failed ? null : <Story showArchive={this.props.showArchive ?? false} />; }
}
