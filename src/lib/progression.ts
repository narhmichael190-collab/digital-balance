export type ProfileMilestoneTone = 'silver' | 'cyan' | 'violet' | 'gold' | 'legend';

export type ProfileMilestone = {
  points: number;
  id: string;
  label: string;
  title: string;
  description: string;
  tone: ProfileMilestoneTone;
};

export const PROFILE_MILESTONES: ProfileMilestone[] = [
  { points: 1000, id: 'established', label: 'Established', title: 'Established', description: 'Reached 1,000 leaderboard points.', tone: 'silver' },
  { points: 1500, id: 'focused', label: 'Focused', title: 'Focused', description: 'Reached 1,500 leaderboard points.', tone: 'cyan' },
  { points: 2500, id: 'locked-in', label: 'Locked In', title: 'Locked In', description: 'Unlocked the 2.5K profile aura.', tone: 'violet' },
  { points: 5000, id: 'elite', label: 'Elite', title: 'Elite', description: 'Reached 5,000 leaderboard points.', tone: 'gold' },
  { points: 10000, id: 'legend', label: 'Legend', title: 'Legend', description: 'Reached 10,000 leaderboard points.', tone: 'legend' },
];

export function getProfileMilestones(points: number): ProfileMilestone[] {
  return PROFILE_MILESTONES.filter(item => points >= item.points);
}

export function getCurrentProfileMilestone(points: number): ProfileMilestone | null {
  const unlocked = getProfileMilestones(points);
  return unlocked[unlocked.length - 1] ?? null;
}

export function getNextProfileMilestone(points: number): ProfileMilestone | null {
  return PROFILE_MILESTONES.find(item => points < item.points) ?? null;
}

export function profileProgressLabel(points: number): string {
  const next = getNextProfileMilestone(points);
  if (!next) return 'All profile milestones unlocked';
  return `${Math.max(0, next.points - points).toLocaleString()} points to ${next.label}`;
}
