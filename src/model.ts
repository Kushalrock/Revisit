import { createEmptyCard, fsrs, Rating as Grade, type Card } from 'ts-fsrs';

export type Block = { id: string } & (
  | { type: 'text' | 'pitfall'; text: string }
  | { type: 'equation'; latex: string; label: string }
  | { type: 'table'; caption: string; columns: string[]; rows: (string | number | null)[][] }
  | { type: 'image'; path: string; caption: string; alt: string }
  | { type: 'worked_example'; prompt: string; steps: string[]; result: string }
);
export type Subtopic = { id: string; title: string; short_title?: string; source_pages?: number[]; blocks: Block[] };
type Item = { id: string; subtopic_id: string; feedback_block_id: string; prompt: string };
export type Recall = Item & { answer: string };
export type Choice = { id: string; text: string; rationale: string };
export type Question = Item & (
  | { options: Choice[]; correct_option_id: string }
  | { answer: number; tolerance: number; unit?: string }
);
export type Vignette = { id: string; title: string; setup: string; exhibit_ids: string[]; questions: Question[] };
export type Manifest = {
  format_version: 1; pack_id: string; revision: number; title: string; subject: string;
  project?: string; order?: number; subtopics: Subtopic[];
  source?: { filename: string; pdf_pages: number[] };
  recall?: Recall[]; vignettes?: Vignette[]; questions?: Question[];
};
export type StudyPack = { manifest: Manifest; assets: Record<string, string> };
export type Project = { id: string; title: string; subjects?: string[] };
export type Placement = { id: string; projectId: string; subject: string; revision: number; addedAt: number; practice: boolean };
export type Topic = Placement & StudyPack;
export type Rating = 'missed' | 'partly' | 'got';
export type Result = {
  id: string; at: number; packId: string; subtopicId: string; itemId: string;
  kind: 'recall' | 'question'; rating: Rating;
};
export type Ref = { packId: string; subtopicId: string };
export type Bookmark = Ref & { id: string; revision: number; blockId: string; step?: number; savedAt: number };
export const bookmarkId = (packId: string, revision: number, blockId: string, step?: number) =>
  `${packId}/${revision}/${blockId}/${step ?? 'block'}`;
export type Phase = 'Explain' | 'Example' | 'Recall' | 'Question';
export type Step = ({ phase: 'Explain' | 'Example'; ids: string[] }
  | { phase: 'Recall' | 'Question'; id: string }) & { packId?: string; revision?: number; subtopicId?: string };
export type TestOptions = { feedback: 'immediate' | 'end'; seconds: number; limit: number };
export const answerKey = (step: Step) => 'id' in step ? step.packId ? `${step.packId}/${step.id}` : step.id : '';
export type Session = Ref & {
  id: string; revision: number; index: number; steps: Step[]; results: string[];
  mode: 'focus' | 'shuffle' | 'test'; longer: boolean; queue?: Ref[];
  answers: Record<string, string>;
  testOptions?: TestOptions;
  deadline?: number;
};
export const allQuestions = (pack: Manifest) => [
  ...(pack.questions ?? []).map(question => ({ question, vignette: undefined })),
  ...(pack.vignettes ?? []).flatMap(vignette => vignette.questions.map(question => ({ question, vignette }))),
];
export const findBlock = (pack: Manifest, id: string) =>
  pack.subtopics.flatMap(section => section.blocks).find(block => block.id === id);

export function stepsFor(pack: Manifest, subtopic: Subtopic, longer = false): Step[] {
  const explain = subtopic.blocks.filter(block => block.type !== 'worked_example').map(block => block.id);
  const examples = subtopic.blocks.filter(block => block.type === 'worked_example').map(block => block.id);
  const recall = (pack.recall ?? []).filter(item => item.subtopic_id === subtopic.id);
  const questions = allQuestions(pack).filter(({ question }) => question.subtopic_id === subtopic.id);
  return [
    ...(explain.length ? [{ phase: 'Explain' as const, ids: explain }] : []),
    ...(examples.length ? [{ phase: 'Example' as const, ids: longer ? examples : examples.slice(0, 1) }] : []),
    ...(longer ? recall : recall.slice(0, 1)).map(item => ({ phase: 'Recall' as const, id: item.id })),
    ...(longer ? questions : questions.slice(0, 1)).map(({ question }) => ({ phase: 'Question' as const, id: question.id })),
  ];
}

export function reviewQueue(events: Result[]) {
  const grouped = new Map<string, { last: Result; streak: number; due: boolean }>();
  for (const event of [...events].sort((a, b) => a.at - b.at)) {
    const key = `${event.packId}/${event.itemId}`;
    const previous = grouped.get(key);
    const streak = event.rating === 'got' ? (previous?.streak ?? 0) + 1 : 0;
    const due = event.rating !== 'got' || !!previous?.due && streak < 2;
    grouped.set(key, { last: event, streak, due });
  }
  return [...grouped.values()].filter(item => item.due).map(item => item.last).reverse();
}

const scheduler = fsrs({ enable_fuzz: false });
export function scheduledReviews(events: Result[], now = Date.now()) {
  const cards = new Map<string, { last: Result; card: Card }>();
  for (const event of [...events].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))) {
    const key = `${event.packId}/${event.itemId}`;
    const card = cards.get(key)?.card ?? createEmptyCard<Card>(event.at);
    const grade = event.rating === 'got' ? Grade.Good : event.rating === 'partly' ? Grade.Hard : Grade.Again;
    cards.set(key, { last: event, card: scheduler.next(card, event.at, grade).card });
  }
  return [...cards.values()].filter(item => item.card.due.getTime() <= now)
    .sort((a, b) => a.card.due.getTime() - b.card.due.getTime()).map(item => item.last);
}
export type CollectionEntry = { pack: StudyPack; subject: string };
export type StudyCollection = { kind: 'collection'; title: string; project: string; entries: CollectionEntry[] };
