import type { FocusSession } from './types';

// Season windows are supplied by the server so future seasons use their own dates.
const inSeason = (iso: string, start: number, end: number) => { const t = Date.parse(iso); return t >= start && t <= end; };

export type SeasonDay = { casual: number; smart: number; deep: number; sessions: number };

export function buildSeasonSummary(sessions: FocusSession[], wellbeing: { completedAt: string }[], startsAt: string, endsAt: string) {
  const start = Date.parse(startsAt), end = Date.parse(endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) throw new Error('Invalid season window');
  const days: Record<string, SeasonDay> = {};
  for (const s of sessions) {
    if (!inSeason(s.completed_at, start, end)) continue;
    const key = new Date(s.completed_at).toISOString().slice(0, 10);
    const day = (days[key] ??= { casual: 0, smart: 0, deep: 0, sessions: 0 });
    const mode = s.mode === 'Casual' ? 'casual' : s.mode === 'Deep Focus' ? 'deep' : 'smart';
    day[mode] = Math.min(1440, day[mode] + s.minutes);
    day.sessions = Math.min(288, day.sessions + 1);
  }
  return { days, wellbeingBreaks: wellbeing.filter(r => inSeason(r.completedAt, start, end)).length };
}
