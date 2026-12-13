import { useState, type FormEvent } from 'react';
import { ArrowRight, Shuffle, SquareCheckBig, X } from 'lucide-react';
import { allQuestions, type Project, type Step, type TestOptions, type Topic } from './model';

export function PracticeSetup({ mode, topics, projects, initialScope = 'all', onClose, onStart }: {
  mode: 'shuffle' | 'test'; topics: Topic[]; projects: Project[]; initialScope?: string;
  onClose: () => void; onStart: (steps: Step[], options?: TestOptions) => void;
}) {
  const [scope, setScope] = useState(initialScope);
  const [count, setCount] = useState(10);
  const [timer, setTimer] = useState(false);
  const [feedback, setFeedback] = useState<TestOptions['feedback']>('immediate');
  const [includeQuestions, setIncludeQuestions] = useState(true);
  const selected = topics.filter(topic => topic.practice && (scope === 'all' || scope === `pack/${topic.id}`
    || scope === `project/${topic.projectId}` || scope === `subject/${topic.projectId}/${topic.subject}`));
  const groups = selected.flatMap(topic => {
    const refs = (question: { id: string; subtopic_id: string }, phase: 'Recall' | 'Question'): Step =>
      ({ id: question.id, subtopicId: question.subtopic_id, packId: topic.id, revision: topic.revision, phase });
    const recall = mode === 'shuffle' ? (topic.manifest.recall ?? []).map(item =>
      [refs(item, 'Recall')]) : [];
    if (mode === 'shuffle' && !includeQuestions) return recall;
    return [...recall, ...(topic.manifest.questions ?? []).map(question => [refs(question, 'Question')]),
      ...(topic.manifest.vignettes ?? []).map(vignette => vignette.questions.map(question => refs(question, 'Question')))];
  });
  const total = groups.reduce((sum, group) => sum + group.length, 0);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!total) return;
    const choices = [...groups];
    if (mode === 'shuffle') for (let i = choices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1)); [choices[i], choices[j]] = [choices[j], choices[i]];
    }
    const steps: Step[] = [];
    for (const group of choices) {
      steps.push(...group);
      if (steps.length >= count) break;
    }
    onStart(steps, mode === 'test' ? { limit: count, feedback, seconds: timer ? 180 : 0 } : undefined);
  }
  return <div className="scrim" onClick={onClose}><section className="feedback-sheet import-sheet" role="dialog" aria-modal="true"
    aria-label={mode === 'test' ? 'Set up test' : 'Set up shuffle'} onClick={event => event.stopPropagation()}>
    <div className="section-head"><h2>{mode === 'test' ? 'Set up test' : 'Set up shuffle'}</h2>
      <button className="icon-button" aria-label="Close practice setup" onClick={onClose}><X size={20}/></button></div>
    <form className="practice-setup" onSubmit={submit}>
      <div className="import-title"><span className="sage-icon">{mode === 'test' ? <SquareCheckBig size={20}/> : <Shuffle size={20}/>}</span>
        <div><p className="kicker">{mode === 'test' ? 'Test' : 'Shuffle'}</p><h3>{mode === 'test' ? 'Practice at your pace' : 'Mix what you study'}</h3></div></div>
      <label className="field">Scope<select value={scope} onChange={event => setScope(event.target.value)}>
        <option value="all">All study packs</option>
        {projects.map(project => <optgroup key={project.id} label={project.title}>
          <option value={`project/${project.id}`}>All of {project.title}</option>
          {[...new Set(topics.filter(topic => topic.projectId === project.id).map(topic => topic.subject))].map(subject =>
            <option value={`subject/${project.id}/${subject}`} key={subject}>{subject}</option>)}
          {topics.filter(topic => topic.projectId === project.id).map(topic =>
            <option disabled={mode === 'test' && !allQuestions(topic.manifest).length} key={topic.id} value={`pack/${topic.id}`}>{topic.manifest.title}</option>)}
        </optgroup>)}
      </select></label>
      <label className="field">{mode === 'test' ? 'Questions' : 'Cards'}<select value={count} onChange={event => setCount(+event.target.value)}>
        {[5, 10, 20, 40].map(amount => <option key={amount} value={amount}>{amount}</option>)}
      </select></label>
      <p className="muted setup-note">{total} available · Vignette questions stay together.</p>
      {mode === 'test' ? <>
        <p className="kicker">Feedback</p><div className="segmented"><button aria-pressed={feedback === 'immediate'} type="button" onClick={() => setFeedback('immediate')}>After each</button>
          <button aria-pressed={feedback === 'end'} type="button" onClick={() => setFeedback('end')}>At the end</button></div>
        <label className="check-line"><input type="checkbox" checked={timer} onChange={event => setTimer(event.target.checked)}/> Three minutes per question</label>
      </> : <label className="check-line"><input type="checkbox" checked={includeQuestions} onChange={event => setIncludeQuestions(event.target.checked)}/> Include application questions</label>}
      <button className="primary wide" disabled={!total}>{mode === 'test' ? 'Start test' : 'Start shuffle'}<ArrowRight size={18}/></button>
    </form>
  </section></div>;
}
