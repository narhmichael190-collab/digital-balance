import type { FocusSession } from './types';

// Season 1 window, matching the seasons table. Days are UTC so devices merge cleanly.
const START = Date.parse('2026-11-28T00:00:00Z');
const END = Date.parse('2026-12-28T23:59:59Z');
const inSeason = (iso: string) => { const t = Date.parse(iso); return t >= START && t <= END; };

export type SeasonDay = { casual: number; smart: number; deep: number; sessions: number };

export function buildSeasonSummary(sessions: FocusSession[], wellbeing: { completedAt: string }[]) {
  const days: Record<string, SeasonDay> = {};
  for (const s of sessions) {
    if (!inSeason(s.completed_at)) continue;
    const key = new Date(s.completed_at).toISOString().slice(0, 10);
    const day = (days[key] ??= { casual: 0, smart: 0, deep: 0, sessions: 0 });
    const mode = s.mode === 'Casual' ? 'casual' : s.mode === 'Deep Focus' ? 'deep' : 'smart';
    day[mode] = Math.min(1440, day[mode] + s.minutes);
    day.sessions = Math.min(288, day.sessions + 1);
  }
  return { days, wellbeingBreaks: wellbeing.filter(r => inSeason(r.completedAt)).length };
}
