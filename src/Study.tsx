import { useEffect, useState } from 'react';
import { ArrowRight, Bookmark as BookmarkIcon, ChevronRight, PanelTop, X } from 'lucide-react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { allQuestions, answerKey, findBlock, type Block, type Rating, type Session, type StudyPack } from './model';

export function StageStrip({ phases, active }: { phases: string[]; active: string }) {
  return <div className="stages" aria-label="Study stages">{phases.map(phase =>
    <span key={phase} className={phase === active ? 'active' : phases.indexOf(phase) < phases.indexOf(active) ? 'stage-done' : ''}>{phase}</span>)}</div>;
}

export type BlockBookmark = { saved: (step?: number) => boolean; toggle: (step?: number) => void };

export function LessonBlock({ block, pack, reveal = false, numbered = false, bookmark, focusStep }: {
  block: Block; pack: StudyPack; reveal?: boolean; numbered?: boolean; bookmark?: BlockBookmark; focusStep?: number;
}) {
  const [shown, setShown] = useState(reveal ? Infinity : focusStep === undefined ? 0 : focusStep + 1);
  const saveBlock = (label: string) => bookmark && <button className="icon-button save-mark" type="button"
    aria-label={`Save ${label}`} aria-pressed={bookmark.saved()} onClick={() => bookmark.toggle()}><BookmarkIcon size={17}/></button>;
  switch (block.type) {
    case 'text': return <p className="prose">{block.text}</p>;
    case 'pitfall': return <aside className="notice revisit"><span className="kicker">Common mistake</span><p>{block.text}</p></aside>;
    case 'equation': {
      let math: string | undefined;
      try {
        math = katex.renderToString(block.latex, { displayMode: true, trust: false, throwOnError: true, output: 'mathml' });
      } catch { /* preserve the source if a renderer command is unsupported */ }
      return <figure className="equation"><figcaption className="bookmark-heading">{block.label}{saveBlock('formula')}</figcaption>{math
        ? <div dangerouslySetInnerHTML={{ __html: math }}/>
        : <code>{block.latex}</code>}</figure>;
    }
    case 'table': return <div className="table-wrap"><table><caption>{block.caption}</caption><thead><tr>{block.columns.map((column, index) =>
      <th key={index} scope="col">{column}</th>)}</tr></thead><tbody>{block.rows.map((row, index) =>
      <tr key={index}>{row.map((cell, key) => <td key={key}>{cell ?? '—'}</td>)}</tr>)}</tbody></table></div>;
    case 'image': return <figure className="exhibit-image"><img src={pack.assets[block.path]} alt={block.alt}/><figcaption className="bookmark-heading">{block.caption}{saveBlock('chart')}</figcaption></figure>;
    case 'worked_example': return <section className="worked"><p className={`prose ${numbered ? 'worked-prompt' : ''}`}>{block.prompt}</p>
      {numbered && (() => {
        const section = pack.manifest.subtopics.find(item => item.blocks.some(candidate => candidate.id === block.id));
        const previous = section?.blocks[section.blocks.findIndex(candidate => candidate.id === block.id) - 1];
        return previous?.type === 'table' && <div className="worked-input"><LessonBlock block={previous} pack={pack}/></div>;
      })()}
      <ol className="worked-steps">{block.steps.slice(0, shown).map((step, index) =>
        <li key={index} data-saved-step={focusStep === index || undefined} className={reveal || focusStep === index ? 'highlight' : ''}><span aria-hidden="true" className="step-number">{index+1}</span><div>{step}
          {bookmark && <button className="plain save-mark step-save" type="button" aria-label={`Save step ${index + 1}`}
            aria-pressed={bookmark.saved(index)} onClick={() => bookmark.toggle(index)}><BookmarkIcon size={15}/>{bookmark.saved(index) ? 'Saved' : 'Save this step'}</button>}
        </div></li>)}</ol>
      {shown < block.steps.length
        ? <div className="worked-reveal"><span className="step-number placeholder" aria-hidden="true">{shown+1}</span>
          <div><p>Work out the next step before you look.</p><button className="outline" onClick={() => setShown(shown + 1)}>Reveal {shown ? 'next step' : 'first step'}</button></div></div>
        : <div className="notice"><span className="kicker">Result</span><p>{block.result}</p></div>}</section>;
  }
}

function Exhibit({ block, pack, bookmark }: { block: Block; pack: StudyPack; bookmark?: BlockBookmark }) {
  if (block.type !== 'table' || block.columns.length < 2 || block.columns.length > 3 || block.rows.length > 9) {
    return <LessonBlock block={block} pack={pack} bookmark={bookmark}/>;
  }
  return <dl className="vignette-inputs" aria-label={block.caption}>{block.rows.map(([label, value, unit], index) =>
    <div key={index}><dt>{label}</dt><dd>{value}{unit != null && unit !== '' && <> <small>{unit}</small></>}</dd></div>
  )}</dl>;
}

type Props = {
  session: Session; pack: StudyPack; saving: boolean;
  onLeave: () => void; onNext: () => void;
  bookmarkFor: (pack: StudyPack, block: Block) => BlockBookmark;
  onRate: (itemId: string, subtopicId: string, kind: 'recall' | 'question', rating: Rating, answer: string) => void;
};

export function Study({ session, pack, onLeave, onNext, onRate, saving, bookmarkFor }: Props) {
  const step = session.steps[session.index];
  const [revealed, setRevealed] = useState(false);
  const [typed, setTyped] = useState(false);
  const [selection, setSelection] = useState('');
  const [source, setSource] = useState<Block>();
  const [exhibits, setExhibits] = useState(true);
  const [exhibitTab, setExhibitTab] = useState('setup');
  const [time, setTime] = useState(Date.now);
  const subtopic = pack.manifest.subtopics.find(item => item.id === (step.subtopicId ?? session.subtopicId))!;
  const recall = step.phase === 'Recall' ? pack.manifest.recall?.find(item => item.id === step.id) : undefined;
  const quiz = step.phase === 'Question' ? allQuestions(pack.manifest).find(item => item.question.id === step.id) : undefined;
  const question = quiz?.question;
  const exhibitBlocks = (quiz?.vignette?.exhibit_ids ?? []).flatMap(id => findBlock(pack.manifest, id) ?? []);
  const savedAnswer = session.answers[answerKey(step)];
  const submitted = savedAnswer !== undefined;
  const showFeedback = submitted && session.testOptions?.feedback !== 'end';
  const seconds = session.deadline ? Math.max(0, Math.ceil((session.deadline - time) / 1000)) : undefined;
  const allPhases = [...new Set(session.steps.map(item => item.phase))];
  const sourceLink = (blockId: string) => <button className="source-link" onClick={() => setSource(findBlock(pack.manifest, blockId))}>
    View explanation <ChevronRight size={17}/></button>;
  function check(expired = false) {
    if (!question || submitted || saving || (!selection.trim() && !expired)) return;
    const answer = selection.trim();
    const actual = Number(answer.replace(/,/g, ''));
    const correct = 'options' in question ? answer === question.correct_option_id
      : !!answer && Number.isFinite(actual) && Math.abs(actual - question.answer) <= question.tolerance;
    onRate(question.id, question.subtopic_id, 'question', correct ? 'got' : 'missed', answer);
  }
  useEffect(() => {
    if (!session.deadline || submitted) return;
    const id = window.setInterval(() => {
      const now = Date.now(); setTime(now);
      if (now >= session.deadline!) check(true);
    }, 250);
    return () => window.clearInterval(id);
  }, [session.deadline, submitted, saving, selection]);
  const canAdvance = !recall && (!question || submitted) || !!recall && submitted;
  const nextPhase = session.steps[session.index + 1]?.phase;
  const nextLabel = !nextPhase ? 'Finish session' : nextPhase === step.phase ? `Next ${nextPhase.toLowerCase()}` : `Next · ${nextPhase}`;
  const currentWithinPhase = session.steps.slice(0, session.index + 1).filter(item => item.phase === step.phase).length;
  const totalInPhase = session.steps.filter(item => item.phase === step.phase).length;
  return <div className="study">
    <header className="study-top"><button className="icon-button" aria-label="Save and close session" onClick={onLeave}><X size={22}/></button>
      <span>{session.mode === 'focus' ? subtopic.short_title ?? subtopic.title : session.mode === 'test' ? 'Test' : 'Shuffle recall'}</span>
      <small>{seconds === undefined || submitted ? `${session.index + 1} / ${session.steps.length}`
        : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}</small></header>
    <StageStrip phases={allPhases} active={step.phase}/>
    <main className={quiz?.vignette ? 'study-content split' : 'study-content'}>
      {quiz?.vignette && <aside className="vignette">
        <button className="vignette-toggle" aria-expanded={exhibits} onClick={() => setExhibits(!exhibits)}>
          <PanelTop size={15}/><strong>{quiz.vignette.title}</strong><ChevronRight size={18}/>
        </button>
        {exhibits && <div className="vignette-body">
          <div className="exhibit-tabs chips" aria-label="Vignette material">
            <button aria-pressed={exhibitTab === 'setup'} onClick={() => setExhibitTab('setup')}>Setup</button>
            {exhibitBlocks.map((block, index) => <button key={block.id} aria-pressed={exhibitTab === block.id} onClick={() => setExhibitTab(block.id)}>
              {block.type === 'table' && exhibitBlocks.filter(item => item.type === 'table').length === 1 ? 'Inputs'
                : block.type === 'image' && block.id.includes('residual') ? 'Residual plot' : `Exhibit ${index + 1}`}
            </button>)}
          </div>
          <div className={exhibitTab === 'setup' ? 'exhibit-current' : 'exhibit-inactive'}>
            <p className="prose">{quiz.vignette.setup}</p>
          </div>
          <div className="vignette-exhibits">{exhibitBlocks.map(block => <div key={block.id} className={exhibitTab === block.id ? 'exhibit-current' : 'exhibit-inactive'}>
            <Exhibit block={block} pack={pack} bookmark={bookmarkFor(pack, block)}/>
          </div>)}</div>
        </div>}
      </aside>}
      <section className="study-reading">
        <div className="section-head">
          <span className="kicker">{step.phase === 'Example' ? 'Worked example' : step.phase === 'Question' ? `Question ${currentWithinPhase} of ${totalInPhase}` : step.phase}</span>
          {step.phase === 'Explain' && subtopic.source_pages && <span className="pill source-pages">Source pp. {subtopic.source_pages.join('–')}</span>}
          {recall && <small>Prompt {currentWithinPhase} of {totalInPhase}</small>}
        </div>
        {('ids' in step) && <>
          {step.phase === 'Explain' && <h1>{subtopic.title}</h1>}
          {step.ids.map(id => {
            const block = findBlock(pack.manifest, id);
            return block && <LessonBlock key={id} block={block} pack={pack} numbered={step.phase === 'Example'} bookmark={bookmarkFor(pack, block)}/>;
          })}
        </>}
        {recall && <>
          <h1>{recall.prompt}</h1>
          {!revealed && !submitted && <div className="segmented"><button aria-pressed={!typed} onClick={() => setTyped(false)}>Think it</button><button aria-pressed={typed} onClick={() => setTyped(true)}>Type it</button></div>}
          {typed && !submitted && <label className="field your-answer">Your answer<textarea aria-label="Your rough answer" placeholder="Put it in your own words…" rows={3} value={selection} onChange={event => setSelection(event.target.value)} readOnly={revealed}/></label>}
          {(revealed || submitted) && <div className="notice model-answer"><span>Model answer</span><p className="prose">{recall.answer}</p>{sourceLink(recall.feedback_block_id)}</div>}
          {revealed && !submitted && <div className="rating"><span>How close were you?</span><div>{(['missed', 'partly', 'got'] as const).map((rating, index) =>
            <button className="outline" key={rating} disabled={saving} onClick={() => onRate(recall.id, recall.subtopic_id, 'recall', rating, rating)}>
              {['Missed', 'Partly', 'Got it'][index]}</button>)}</div></div>}
          {submitted && <p className={`pill ${savedAnswer === 'got' ? 'accent-tint' : 'revisit'}`}>{savedAnswer === 'got' ? 'Got it' : 'Added to revisit'}</p>}
        </>}
        {question && <>
          <h1>{question.prompt}</h1>
          {'options' in question ? <div className="options">{question.options.map((option, index) => {
            const correct = showFeedback && option.id === question.correct_option_id;
            const wrong = showFeedback && option.id === savedAnswer && !correct;
            return <button key={option.id} className={`option ${correct ? 'correct' : wrong ? 'revisit' : ''}`} aria-pressed={(submitted ? savedAnswer : selection) === option.id} disabled={submitted || saving} onClick={() => setSelection(option.id)}>
              <span className="letter">{String.fromCharCode(65 + index)}</span>
              <span>{option.text}{showFeedback && <small>{correct ? 'Correct · ' : wrong ? 'Your answer · ' : ''}{option.rationale}</small>}</span>
            </button>;
          })}</div> : <label className="field">Answer {question.unit ? `(${question.unit})` : ''}<input inputMode="decimal" value={savedAnswer ?? selection} disabled={submitted} onChange={event => setSelection(event.target.value)}/></label>}
          {showFeedback && <>{!('options' in question) && <div className="notice">Expected answer {question.answer} {question.unit}</div>}{sourceLink(question.feedback_block_id)}</>}
          {submitted && !showFeedback && <p className="notice">{savedAnswer ? 'Answer saved. Review it after the test.' : 'Time expired before an answer was saved.'}</p>}
        </>}
      </section>
    </main>
    {(!recall || !revealed || submitted) && <footer className="study-action">
      {canAdvance && <button className="primary wide" disabled={saving} onClick={onNext}>{nextLabel}<ArrowRight size={19}/></button>}
      {recall && !submitted && <button className="primary wide" onClick={() => setRevealed(true)}>Reveal answer<ArrowRight size={19}/></button>}
      {question && !submitted && <button className="primary wide" disabled={saving || !selection.trim() || !('options' in question) && !Number.isFinite(Number(selection.replace(/,/g, '')))} onClick={() => check()}>{session.testOptions?.feedback === 'end' ? 'Save answer' : 'Check answer'}<ArrowRight size={19}/></button>}
    </footer>}
    {source && <div className="scrim" onClick={() => setSource(undefined)}><section className="feedback-sheet" role="dialog" aria-modal="true" aria-label="Linked explanation" onClick={event => event.stopPropagation()}>
      <div className="section-head"><h2>Linked explanation</h2><button autoFocus className="icon-button" aria-label="Close linked explanation" onClick={() => setSource(undefined)}><X size={21}/></button></div>
      <LessonBlock block={source} pack={pack} reveal bookmark={bookmarkFor(pack, source)}/>
    </section></div>}
  </div>;
}
