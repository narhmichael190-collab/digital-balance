import { Component, useEffect, useState, type ReactNode } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { supabase } from '../lib/supabase';
import { getTrackerData } from '../lib/tauri';
import { buildSeasonSummary } from '../lib/seasonSummary';
import './SeasonWrapped.css';

type Wrapped = {
  ready: boolean; goal: number; points: number | null; rank: number | null; players: number | null;
  reward_claimed: boolean | null; seen: boolean; wellbeing_breaks: number; synced_sessions: number;
  focus: { sessions: number; casual: number; smart: number; deep: number; active_days: number; best_day_minutes: number; longest_streak: number };
};
type Slide = { kicker: string; big: string; title: string; lines: string[] };

// Development builds only: Ctrl+Shift+W shows the story with made-up numbers.
const SAMPLE: Wrapped = { ready: true, goal: 6000, points: 3450, rank: 4, players: 22, reward_claimed: false, seen: false, wellbeing_breaks: 11, synced_sessions: 38,
  focus: { sessions: 38, casual: 240, smart: 610, deep: 420, active_days: 17, best_day_minutes: 185, longest_streak: 6 } };

const time = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);
const many = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

function deviceId() {
  const key = 'liba-bilancia-device-id';
  let id = localStorage.getItem(key);
  if (!id) { id = crypto.randomUUID(); localStorage.setItem(key, id); }
  return id;
}

async function load(): Promise<{ userId: string; data: Wrapped; summaryWarning: string | null } | null> {
  if (!supabase) return null;
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return null;
  const [tracker, wellbeing] = await Promise.all([getTrackerData(), invoke<{ completedAt: string }[]>('get_wellbeing_records')]);
  const summary = buildSeasonSummary(tracker.focus_sessions, wellbeing);
  // Never replace an earlier upload with an empty one (for example after local data was deleted).
  let summaryWarning: string | null = null;
  if (Object.keys(summary.days).length || summary.wellbeingBreaks) {
    const { data: accepted, error } = await supabase.rpc('submit_season_summary', { p_device_id: deviceId(), p_days: summary.days, p_wellbeing: summary.wellbeingBreaks });
    if (error) throw error;
    if (accepted === false) {
      summaryWarning = 'This device’s Season 01 activity summary is already linked to another account. Focus and Wellbeing totals from this device were not included in this Wrapped. Your server-recorded Season Points and ranking are unaffected.';
    }
  }
  const { data, error } = await supabase.rpc('get_season_wrapped');
  if (error) throw error;
  return { userId: session.user.id, data: data as Wrapped, summaryWarning };
}

function slidesFor(d: Wrapped): Slide[] {
  const f = d.focus, minutes = f.casual + f.smart + f.deep, points = d.points ?? 0, reached = points >= d.goal;
  const mode = [['Casual', f.casual], ['Smart', f.smart], ['Deep Focus', f.deep]].sort((a, b) => Number(b[1]) - Number(a[1]))[0][0];
  const slides: Slide[] = [{ kicker: 'LIBA BILANCIA PRESENTS', big: '01', title: 'Your Season 01 Wrapped', lines: ['Your journey. Your progress. Your season.'] }];
  if (d.points != null) slides.push({ kicker: 'YOUR JOURNEY', big: points.toLocaleString(), title: 'Season Points',
    lines: [`${Math.min(100, Math.floor(points / d.goal * 100))}% of the ${d.goal.toLocaleString()} target`, reached ? 'You reached it. First Light is complete.' : 'Every one of them was earned.'] });
  if (f.sessions) slides.push({ kicker: 'YOUR FOCUS', big: time(minutes), title: 'spent in Focus', lines: [many(f.sessions, 'session'), `You leaned on ${mode} mode`] });
  if (f.sessions) slides.push({ kicker: 'YOUR RHYTHM', big: String(f.longest_streak), title: f.longest_streak === 1 ? 'day best streak' : 'days in a row at your best',
    lines: [many(f.active_days, 'active day'), `Biggest day: ${time(f.best_day_minutes)}`, ...(d.wellbeing_breaks ? [many(d.wellbeing_breaks, 'Wellbeing break')] : [])] });
  if (d.rank != null) slides.push({ kicker: 'YOUR STANDING', big: `#${d.rank}`, title: `of ${many(d.players ?? 0, 'player')}`, lines: ['Final Season 01 ranking'] });
  slides.push({ kicker: 'YOUR FIRST LIGHT', big: '✦', title: d.reward_claimed ? 'The First Light cache is yours' : reached ? 'Your cache is waiting' : 'Thank you for being here',
    lines: [d.reward_claimed ? 'Claimed and counted.' : reached ? 'Open it on the Season page.' : 'You were part of the very first season.'] });
  slides.push({ kicker: 'SEASON 01 COMPLETE', big: '02', title: 'Your next chapter starts soon', lines: ['Season 2 is on its way.'] });
  return slides;
}

async function saveCard(d: Wrapped) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080; canvas.height = 1350;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('No canvas');
  const sky = c.createLinearGradient(0, 0, 0, 1350);
  sky.addColorStop(0, '#171a4a'); sky.addColorStop(0.6, '#7a3f86'); sky.addColorStop(1, '#f49a6c');
  c.fillStyle = sky; c.fillRect(0, 0, 1080, 1350);
  c.fillStyle = '#ffd98a'; c.beginPath(); c.arc(540, 1350, 260, 0, Math.PI * 2); c.fill();
  c.textAlign = 'center'; c.fillStyle = '#fff';
  const write = (text: string, y: number, size: number) => { c.font = `800 ${size}px system-ui, sans-serif`; c.fillText(text, 540, y); };
  write('LIBA BILANCIA', 130, 36); write('SEASON 01 WRAPPED', 210, 64);
  const f = d.focus;
  const stats = [[(d.points ?? 0).toLocaleString(), 'season points'], [time(f.casual + f.smart + f.deep), 'in Focus'], [String(f.active_days), 'active days'], [String(f.longest_streak), 'day best streak']];
  stats.forEach(([value, label], i) => { write(value, 380 + i * 190, 110); write(label, 430 + i * 190, 34); });
  const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/png'));
  if (!blob) throw new Error('No image');
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}

function Story() {
  const [result, setResult] = useState<{ userId: string; data: Wrapped; summaryWarning: string | null } | null>(null);
  const [preview, setPreview] = useState(false);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [note, setNote] = useState('');
  const data = preview ? SAMPLE : result?.data;

  useEffect(() => {
    let alive = true;
    const refresh = () => load().then(next => {
      if (!alive) return;
      setResult(next);
      const d = next?.data;
      if (next && d?.ready && !d.seen && (d.points != null || d.focus.sessions > 0) && !localStorage.getItem(`liba-wrapped-seen:${next.userId}`)) { setIndex(0); setOpen(true); }
    }).catch(error => console.warn('Season Wrapped is not available yet:', error));
    void refresh();
    const auth = supabase?.auth.onAuthStateChange(event => {
      if (event === 'SIGNED_OUT') { setResult(null); setOpen(false); }
      if (event === 'SIGNED_IN') window.setTimeout(refresh, 0);
    });
    window.addEventListener('online', refresh);
    return () => { alive = false; auth?.data.subscription.unsubscribe(); window.removeEventListener('online', refresh); };
  }, []);

  const slides = data ? slidesFor(data) : [];
  const last = slides.length - 1;
  const close = () => {
    setOpen(false);
    if (!preview && result) {
      localStorage.setItem(`liba-wrapped-seen:${result.userId}`, '1');
      void supabase?.rpc('mark_season_wrapped_seen').then(({ error }) => { if (error) console.warn(error); });
    }
    setPreview(false);
  };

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
    return result?.data.ready ? <button className="wr-launch" onClick={() => { setIndex(0); setNote(''); setOpen(true); }}>✦ Season 01 Wrapped</button> : null;
  }
  return <div className="wr" role="dialog" aria-modal="true" aria-label="Season 01 Wrapped">
    <div className="wr-bars">{slides.map((_, i) => <i key={i} className={i <= index ? 'is-on' : ''} />)}</div>
    <button className="wr-skip" onClick={close}>{index === last ? 'Close' : 'Skip'}</button>
    <div className="wr-sun" style={{ bottom: `${-28 + (index / Math.max(1, last)) * 22}vmin` }} aria-hidden="true" />
    <section className="wr-slide" key={index}>
      <span>{slide.kicker}</span><strong>{slide.big}</strong><h2>{slide.title}</h2>
      {slide.lines.map(line => <p key={line}>{line}</p>)}
      {!preview && index === 0 && result?.summaryWarning && <p className="wr-warning" role="status">{result.summaryWarning}</p>}
      {preview && <p><em>Preview with sample numbers</em></p>}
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
export default class SeasonWrapped extends Component<object, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render(): ReactNode { return this.state.failed ? null : <Story />; }
}
