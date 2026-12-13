import type { Result, Topic } from './model';
import { allQuestions } from './model';

export const levels = ['New', 'Shaky', 'Solid', 'Mastered'] as const;
export type Mastery = typeof levels[number];
export type Override = { level: Mastery; at: number };

export function mastery(topic: Topic, subtopicId: string, history: Result[], override?: Override): Mastery {
  const items = [...(topic.manifest.recall ?? []), ...allQuestions(topic.manifest).map(({question}) => question)]
    .filter(item => item.subtopic_id === subtopicId);
  const ids = new Set(items.map(item => item.id));
  const attempts = history.filter(item => item.packId === topic.id && item.subtopicId === subtopicId && ids.has(item.itemId))
    .sort((a,b) => b.at - a.at);
  if (override && override.at > (attempts[0]?.at ?? 0)) return override.level;
  const latest = new Map<string, Result>();
  for (const item of attempts) if (!latest.has(item.itemId)) latest.set(item.itemId, item);
  if (!latest.size) return 'New';
  if ([...latest.values()].some(item => item.rating !== 'got')) return 'Shaky';
  return latest.size === items.length && items.every(item =>
    attempts.filter(attempt => attempt.itemId === item.id).slice(0, 2).filter(attempt => attempt.rating === 'got').length === 2
  ) ? 'Mastered' : 'Solid';
}

export function MasteryChip({ level, inline = false }: { level: Mastery; inline?: boolean }) {
  return <span className={`mastery ${inline ? 'mastery-inline' : ''} mastery-${level.toLowerCase()}`}>
    <span className="mastery-segments" aria-hidden="true">{[1,2,3].map(n =>
      <i key={n} className={n <= levels.indexOf(level) ? 'filled' : ''}/>)}</span><span>{level}</span>
  </span>;
}

export function MasteryBar({ counts, label = false }: { counts: Record<Mastery, number>; label?: boolean }) {
  const total = levels.reduce((sum, level) => sum + counts[level], 0);
  const ordered = [...levels].reverse();
  return <><div className="mastery-bar" aria-hidden="true">{total ? ordered.map(level => counts[level] > 0 &&
    <i key={level} className={level.toLowerCase()} style={{ flex: counts[level] }}/>) : <i className="new" style={{ flex: 1 }}/>}</div>
    {label && <div className="mastery-legend">{ordered.map(level =>
      <span key={level}><i className={level.toLowerCase()}/>{level} {counts[level]}</span>)}</div>}</>;
}
