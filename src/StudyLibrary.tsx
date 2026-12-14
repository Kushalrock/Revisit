import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Bookmark as BookmarkIcon, ChevronRight, Search, X } from 'lucide-react';
import { LessonBlock, type BlockBookmark } from './Study';
import { allQuestions, type Block, type Bookmark, type Project, type Question, type StudyPack, type Subtopic, type Topic } from './model';

type Entry = {
  topic: Topic; section: Subtopic; path: string; titleIndex: string; contextIndex: string;
  blocks: { block: Block; label: string; content: string }[]; questions: Question[];
};
type Preview = { title: string; path: string; pack: StudyPack; blocks: Block[]; blockId?: string; step?: number };
const normalize = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const cashFlow = /\b(?:cfo|operating cash flows?|cash flows? from operat(?:ions|ing activities))\b/g;
const searchText = (value: string) => normalize(value).replace(cashFlow, 'cash flow operations');
const words = (query: string) => [...new Set(searchText(query).split(' ').filter(word => word.length > 1 || /\d/.test(word)))];
const contains = (content: string, term: string) => content.startsWith(term) || content.includes(` ${term}`);

function blockContent(block: Block) {
  switch (block.type) {
    case 'text':
    case 'pitfall': return block.text;
    case 'equation': return `${block.label} ${block.latex}`;
    case 'image': return `${block.caption} ${block.alt}`;
    case 'table': return [block.caption, ...block.columns, ...block.rows.flat()].join(' ');
    case 'worked_example': return [block.prompt, ...block.steps, block.result].join(' ');
  }
}

function blockLabel(block: Block) {
  switch (block.type) {
    case 'equation': return block.label || 'Formula';
    case 'image': return block.caption || block.alt || 'Chart';
    case 'table': return block.caption || 'Table';
    case 'worked_example': return block.prompt;
    default: return block.text;
  }
}

function compact(text: string, terms: string[] = []) {
  const line = text.replace(/\s+/g, ' ').trim();
  if (line.length <= 148) return line;
  const lower = line.toLowerCase();
  const at = terms.map(term => lower.indexOf(term)).find(index => index >= 0) ?? 0;
  const start = Math.max(0, at - 32);
  return `${start ? '…' : ''}${line.slice(start, start + 148)}${start + 148 < line.length ? '…' : ''}`;
}

type Props = {
  mode: 'search' | 'saved'; topics: Topic[]; projects: Project[]; bookmarks: Bookmark[]; revisions: Map<string, StudyPack>;
  onClose: () => void; onQuiz: (topic: Topic, question: Question) => void; onRemove: (bookmark: Bookmark) => void;
  bookmarkFor: (pack: StudyPack, block: Block) => BlockBookmark;
  status?: React.ReactNode;
};

export function StudyLibrary({ mode, topics, projects, bookmarks, revisions, onClose, onQuiz, onRemove, bookmarkFor, status }: Props) {
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState<Preview>();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const previewTitle = useRef<HTMLHeadingElement>(null);
  const lastResult = useRef<HTMLElement | null>(null);
  useEffect(() => {
    dialog.current?.showModal();
    if (mode === 'search') input.current?.focus();
  }, [mode]);
  useEffect(() => {
    if (!preview) return;
    body.current?.scrollTo(0, 0);
    previewTitle.current?.focus({ preventScroll: true });
    if (preview.step !== undefined) body.current?.querySelector('[data-saved-step]')?.scrollIntoView({ block: 'nearest' });
    else if (preview.blockId) body.current?.querySelector('[data-matched-block]')?.scrollIntoView({ block: 'nearest' });
  }, [preview]);

  const projectNames = useMemo(() => new Map(projects.map(project => [project.id, project.title])), [projects]);
  const index = useMemo<Entry[]>(() => mode === 'search' ? topics.flatMap(topic => {
    const path = [projectNames.get(topic.projectId), topic.subject, topic.manifest.title].filter(Boolean).join(' › ');
    const questions = allQuestions(topic.manifest).map(entry => entry.question);
    return topic.manifest.subtopics.map(section => ({
      topic, section, path, titleIndex: searchText([section.title, section.short_title].filter(Boolean).join(' ')),
      contextIndex: searchText(path),
      blocks: section.blocks.map(block => {
        const label = blockContent(block);
        return { block, label, content: searchText(label) };
      }),
      questions: questions.filter(question => question.subtopic_id === section.id),
    }));
  }) : [], [mode, topics, projectNames]);
  const terms = words(query);
  const results = useMemo(() => {
    const terms = words(query);
    if (!terms.length) return [];
    return index.flatMap(entry => {
      const hits = [entry.titleIndex, entry.contextIndex, ...entry.blocks.map(block => block.content)].join(' ');
      if (!terms.every(term => contains(hits, term))) return [];
      const matching = entry.blocks.map(item => ({ ...item,
        score: terms.filter(term => contains(item.content, term)).length + (item.content.includes(terms.join(' ')) ? 2 : 0),
      })).sort((a, b) => b.score - a.score)[0];
      const score = terms.filter(term => contains(entry.titleIndex, term)).length * 5
        + (entry.titleIndex.includes(terms.join(' ')) ? 9 : 0) + (matching?.score ?? 0);
      return [{ ...entry, score, matching: matching?.score ? matching : undefined }];
    }).sort((a, b) => b.score - a.score).slice(0, 30);
  }, [query, index]);
  const saved = [...bookmarks].sort((a, b) => b.savedAt - a.savedAt).flatMap(mark => {
    const topic = topics.find(item => item.id === mark.packId);
    const pack = revisions.get(`${mark.packId}/${mark.revision}`);
    const section = pack?.manifest.subtopics.find(item => item.id === mark.subtopicId);
    const block = section?.blocks.find(item => item.id === mark.blockId);
    if (!pack || !section || !block) return [];
    const path = [topic && projectNames.get(topic.projectId) || pack.manifest.project, topic?.subject ?? pack.manifest.subject, pack.manifest.title, section.title]
      .filter(Boolean).join(' › ');
    const label = block.type === 'worked_example' && mark.step !== undefined ? `Step ${mark.step + 1} · ${block.steps[mark.step]}` : blockLabel(block);
    return [{ mark, pack, path, block, label }];
  });
  function open(value: Preview) {
    lastResult.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPreview(value);
  }
  function back() {
    setPreview(undefined);
    requestAnimationFrame(() => {
      const previous = lastResult.current;
      if (previous?.isConnected) previous.focus();
      else if (mode === 'search') input.current?.focus();
      else dialog.current?.querySelector<HTMLElement>('.library-dialog-close')?.focus();
    });
  }

  return <dialog className="library-dialog feedback-sheet" ref={dialog}
    aria-label={preview?.title ?? (mode === 'search' ? 'Search study packs' : 'Saved for later')}
    onCancel={event => { event.preventDefault(); if (preview) back(); else onClose(); }}
    onKeyDown={event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (preview) back();
      else onClose();
    }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="section-head library-dialog-head">
      {preview && <button className="icon-button" aria-label="Back to results" onClick={back}><ArrowLeft size={20}/></button>}
      <h2 tabIndex={-1} ref={previewTitle}>{preview?.title ?? (mode === 'search' ? 'Search study packs' : 'Saved for later')}</h2>
      <button className="icon-button library-dialog-close" aria-label="Close library panel" onClick={onClose}><X size={20}/></button>
    </div>
    {mode === 'search' && <label className="field library-search-field" hidden={!!preview}><span className="sr-only">Search installed study packs</span>
      <Search size={18}/><input ref={input} autoFocus type="search" placeholder="Concept, formula, or topic" value={query} onChange={event => setQuery(event.target.value)}/>
    </label>}
    <div className="library-dialog-body" ref={body}>
      {preview ? <><p className="muted library-path">{preview.path}</p>{preview.blocks.map(block =>
        <div key={block.id} data-matched-block={block.id === preview.blockId || undefined}>
          <LessonBlock pack={preview.pack} block={block} numbered={block.type === 'worked_example'} focusStep={preview.step} bookmark={bookmarkFor(preview.pack, block)}/>
        </div>)}</> : mode === 'search' ? <>
        {(!terms.length || !results.length) && <p className="muted">{!topics.length ? 'Import a study pack to search its content.'
          : !terms.length ? 'Search the study packs on this device, even offline.' : 'No matching subtopics. Try a shorter or more specific term.'}</p>}
        {results.map(({ topic, section, path, matching, questions }) => {
          const explanation = section.blocks.filter(block => block.type !== 'worked_example');
          const examples = section.blocks.filter(block => block.type === 'worked_example');
          return <article className="search-result" key={`${topic.id}/${section.id}`}>
            <h3>{section.title}</h3><small className="library-path">{path}</small>
            {matching && <p>{compact(matching.label, terms)}</p>}
            <div className="search-actions">
              {!!explanation.length && <button className="outline" onClick={() => open({ title: section.title, path, pack: topic, blocks: explanation, blockId: matching?.block.id })}>Explain</button>}
              {!!examples.length && <button className="outline" onClick={() => open({ title: 'Worked examples', path: `${path} › ${section.title}`, pack: topic, blocks: examples, blockId: matching?.block.id })}>Worked example</button>}
              {!!questions.length && <button className="outline" onClick={() => onQuiz(topic, questions[0])}>Quiz</button>}
            </div>
          </article>;
        })}
      </> : !saved.length ? <p className="muted">Save a formula, chart, or worked step while studying to find it here.</p>
        : saved.map(({ mark, pack, path, block, label }) => <div className="saved-entry" key={mark.id}>
          <button className="row" onClick={() => open({ title: block.type === 'worked_example' ? `Worked step ${(mark.step ?? 0) + 1}`
            : block.type === 'equation' ? 'Saved formula' : 'Saved chart', path, pack, blocks: [block], step: mark.step })}>
            <span><strong>{compact(label)}</strong><small>{path}</small></span><ChevronRight size={17}/>
          </button>
          <button className="icon-button save-mark" aria-label={`Remove bookmark for ${compact(label)}`}
            aria-pressed="true" onClick={() => onRemove(mark)}><BookmarkIcon size={17}/></button>
        </div>)}
    </div>
    {status}
  </dialog>;
}
