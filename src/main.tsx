import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { ArrowLeft, ArrowRight, Bell, BookOpen, Bookmark as BookmarkIcon, Check, ChevronRight, Cloud, Download, FileText, House, LibraryBig, Minus, MoreHorizontal, Plus, Search, Shuffle, Smartphone, SquareCheckBig, UserRound, X } from 'lucide-react';
import { Study, StageStrip, LessonBlock } from './Study';
import { completeSetup, install, installPacks, library, pinnedTopic, preferences, saveProject, saveSession, saveSettings, storeBookmark } from './db';
import { allQuestions, answerKey, bookmarkId, findBlock, scheduledReviews, reviewQueue, stepsFor, type Block, type Bookmark, type CollectionEntry, type Project, type Rating, type Ref, type Result, type Session, type Step, type StudyCollection, type StudyPack, type TestOptions, type Topic } from './model';
import { createCollectionZip, readStudyArchive } from './packs.mjs';
import { levels, mastery, MasteryBar, MasteryChip } from './design';
import { ServerConnection, ServerSettings } from './ServerSettings';
import { AccountProfile } from './AccountProfile';
import { Collections } from './Collections';
import { useCloud } from './useCloud';
import { activeWorkspace, applyRecords, placePack, removePublication, savePublication, snapshot } from './db';
import { verifyRecord, type Account } from './cloud';
import { PracticeSetup } from './PracticeSetup';
import { StudyLibrary } from './StudyLibrary';
import { haptic, nativeStudyAvailable, ReminderSettings } from './StudySettings';
import sampleManifest from '../examples/average-speed/manifest.json';
import './styles.css';

const tabs = [{ label: 'Home', icon: House }, { label: 'Library', icon: LibraryBig }, { label: 'Practice', icon: Shuffle }, { label: 'You', icon: UserRound }] as const;
type Tab = typeof tabs[number]['label'];
type Data = Awaited<ReturnType<typeof library>>;
const initial: Data = { projects: [], topics: [], revisions: new Map(), events: [], publications: [], bookmarks: [], session: null, settings: preferences };
const phaseNames = (topic: Topic, id: string) => {
  const section = topic.manifest.subtopics.find(item => item.id === id);
  return section ? [...new Set(stepsFor(topic.manifest, section).map(step => step.phase))] : [];
};
const ids = (pack: StudyPack) => new Set([...(pack.manifest.recall ?? []).map(item => item.id),
  ...allQuestions(pack.manifest).map(({ question }) => question.id)]);
const message = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong.';
const NativeFiles = registerPlugin<{
  takePack(): Promise<{ name?: string; data?: string }>;
  saveBackup(input: { name: string; data: string }): Promise<void>;
  writeZipChunk(input: { id?: string; data: string }): Promise<{ id: string }>;
  saveZip(input: { id: string; name: string }): Promise<void>;
  discardZip(input: { id: string }): Promise<void>;
  addListener(name: 'packAvailable', listener: () => void): Promise<{ remove(): Promise<void> }>;
}>('RevisitFiles');

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function saveCollection(title: string, project: string, entries: CollectionEntry[]) {
  const zip = await createCollectionZip(title, project, entries);
  const safeName = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim() || 'Study collection';
  const name = `${safeName}.zip`;
  if (!Capacitor.isNativePlatform()) { download(zip, name); return; }
  // Keep archive bytes out of the Android activity result's saved state.
  const chunkSize = 192 * 1024;
  let id: string | undefined;
  try {
    for (let offset = 0; offset < zip.size; offset += chunkSize) {
      const bytes = new Uint8Array(await zip.slice(offset, offset + chunkSize).arrayBuffer());
      let binary = '';
      for (let index = 0; index < bytes.length; index += 8192) binary += String.fromCharCode(...bytes.subarray(index, index + 8192));
      id = (await NativeFiles.writeZipChunk({ id, data: btoa(binary) })).id;
    }
    if (id) await NativeFiles.saveZip({ id, name });
  } finally {
    if (id) await NativeFiles.discardZip({ id }).catch(() => {});
  }
}

function App() {
  const [data, setData] = useState(initial);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<Tab>('Home');
  const [projectId, setProjectId] = useState('');
  const [packId, setPackId] = useState('');
  const [homeScope, setHomeScope] = useState('');
  const [working, setWorking] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [pending, setPending] = useState<StudyPack>();
  const [pendingCollection, setPendingCollection] = useState<StudyCollection>();
  const [collectionVisibility, setCollectionVisibility] = useState<'private' | 'shared'>('private');
  const [destination, setDestination] = useState('');
  const [subject, setSubject] = useState('');
  const [editingPlacement, setEditingPlacement] = useState(false);
  const [libraryScope, setLibraryScope] = useState<'projects'|'shared'>('projects');
  const [practiceId, setPracticeId] = useState('');
  const [showRevisit, setShowRevisit] = useState(false);
  const [newProject, setNewProject] = useState(false);
  const [newSubject, setNewSubject] = useState(false);
  const [moving, setMoving] = useState(false);
  const [guide, setGuide] = useState<'choice' | 'server' | 'ready' | 'done'>();
  const [openStorage, setOpenStorage] = useState(false);
  const [openReminders, setOpenReminders] = useState(false);
  const [reminderPrompt, setReminderPrompt] = useState(false);
  const [studyLibrary, setStudyLibrary] = useState<'search' | 'saved'>();
  const [bookmarkNote, setBookmarkNote] = useState<{ bookmark: Bookmark; saved: boolean }>();
  const [openStudy, setOpenStudy] = useState(false);
  const [completed, setCompleted] = useState<Session>();
  const [practiceSetup, setPracticeSetup] = useState<{ mode: 'shuffle' | 'test'; scope?: string }>();
  const [summaryItem, setSummaryItem] = useState<Result>();
  const file = useRef<HTMLInputElement>(null);
  const backupFile = useRef<HTMLInputElement>(null);
  function refresh() {
    const space = activeWorkspace();
    void library().then(value => { if (activeWorkspace() === space) setData(value); }).catch(error => setError(message(error)));
  }
  const cloud = useCloud(refresh);
  useEffect(() => {
    library().then(setData).catch(error => setError(message(error))).finally(() => setLoaded(true));
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = data.settings.theme;
    document.documentElement.style.setProperty('--reading-size', `${data.settings.textSize}px`);
  }, [data.settings]);
  useEffect(() => { window.scrollTo(0, 0); }, [tab, openStudy, completed, data.session?.index, projectId, packId]);
  useEffect(() => {
    if (!bookmarkNote) return;
    const timeout = setTimeout(() => setBookmarkNote(undefined), 6500);
    return () => clearTimeout(timeout);
  }, [bookmarkNote]);
  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setWorking(true);
    setError('');
    const space = activeWorkspace();
    try { await action(); if (activeWorkspace() === space) setData(await library()); }
    catch (error) { setError(message(error)); }
    finally { lock.current = false; setWorking(false); }
  }
  function navigate(next: Tab) {
    setTab(next); setCompleted(undefined); setNote(''); setShowRevisit(false);
    setOpenStorage(false); setOpenReminders(false); setReminderPrompt(false); setBookmarkNote(undefined);
  }
  const setup = guide ?? (loaded && !cloud.account && !data.settings.setupComplete && !data.projects.length && !data.topics.length ? 'choice' : 'done');
  function changeBookmark(bookmark: Bookmark, saved: boolean) {
    if (working) return;
    void run(async () => { await storeBookmark(bookmark, saved); setBookmarkNote({ bookmark, saved }); });
  }
  function bookmarkFor(pack: StudyPack, block: Block) {
    const { pack_id: packId, revision, subtopics } = pack.manifest;
    return {
      saved: (step?: number) => data.bookmarks.some(mark => mark.id === bookmarkId(packId, revision, block.id, step)),
      toggle: (step?: number) => {
        const subtopic = subtopics.find(section => section.blocks.some(item => item.id === block.id));
        if (!subtopic) return;
        const id = bookmarkId(packId, revision, block.id, step);
        const existing = data.bookmarks.find(mark => mark.id === id);
        changeBookmark(existing ?? { id, packId, revision, subtopicId: subtopic.id, blockId: block.id, step, savedAt: Date.now() }, !existing);
      },
    };
  }
  const selectedProject = data.projects.find(project => project.id === projectId);
  const selectedTopic = data.topics.find(topic => topic.id === packId);
  const active = data.session;
  const activeStep = active?.steps[active.index];
  const activeTopic = active && pinnedTopic(data.topics, data.revisions, { ...active,
    packId: activeStep?.packId ?? active.packId, revision: activeStep?.revision ?? active.revision });
  const due = reviewQueue(data.events).filter(item => data.topics.some(topic => topic.id === item.packId && ids(topic).has(item.itemId)));
  const scheduled = scheduledReviews(data.events).filter(item => data.topics.some(topic => topic.id === item.packId && ids(topic).has(item.itemId)));
  const homeDue = [...new Map([...due, ...scheduled].map(item => [`${item.packId}/${item.itemId}`, item])).values()];
  const practiceTopicSelection = data.topics.find(topic => topic.id === practiceId) ?? data.topics[0];
  const practiceDue = practiceId ? due.filter(item => item.packId === practiceId) : due;
  const practiceRecallCount = practiceTopicSelection?.manifest.recall?.length ?? 0;
  const practiceQuestionCount = practiceTopicSelection ? allQuestions(practiceTopicSelection.manifest).length : 0;
  const scoped = data.topics.filter(topic => !homeScope || topic.projectId === homeScope);
  const nextDue = homeDue.find(item => scoped.some(topic => topic.id === item.packId));
  const homeDueGroups = new Map<string, Result[]>();
  for (const item of homeDue.filter(item => scoped.some(topic => topic.id === item.packId))) {
    const key = `${item.packId}/${item.subtopicId}`;
    homeDueGroups.set(key, [...(homeDueGroups.get(key) ?? []), item]);
  }
  const candidates = scoped.flatMap(topic => topic.manifest.subtopics.map(section => ({ topic, section })))
    .filter(({ topic, section }) => stepsFor(topic.manifest, section).length > 0);
  const previousIds = new Set(data.events.map(item => `${item.packId}/${item.subtopicId}`));
  const nextCandidate = candidates.find(({ topic, section }) => topic.id === nextDue?.packId && section.id === nextDue.subtopicId)
    ?? candidates.find(({ topic, section }) => !previousIds.has(`${topic.id}/${section.id}`)) ?? candidates[0];
  const recommended = nextCandidate?.topic;
  const subtopic = nextCandidate?.section;
  const shortSteps = recommended && subtopic ? stepsFor(recommended.manifest, subtopic) : [];
  const longSteps = recommended && subtopic ? stepsFor(recommended.manifest, subtopic, true) : [];
  const longerAvailable = longSteps.length > shortSteps.length || longSteps.some((step, index) =>
    'ids' in step && 'ids' in shortSteps[index] && step.ids.length > shortSteps[index].ids.length);
  const estimatedMinutes = (activeTopic && active ? active.steps : shortSteps).reduce((total, step) =>
    total + (step.phase === 'Explain' || step.phase === 'Question' ? 3 : step.phase === 'Example' ? 4 : 2), 0);
  const currentRevision = data.topics.find(topic => topic.id === pending?.manifest.pack_id);
  const collectionPreview = pendingCollection?.entries.map(({ pack, subject }) => {
    const installed = data.topics.find(topic => topic.id === pack.manifest.pack_id);
    return { pack, subject, installed, status: !installed ? 'New' :
      installed.revision < pack.manifest.revision ? 'Update' : 'Already installed' };
  }) ?? [];
  const collectionChanges = collectionPreview.filter(entry => entry.status !== 'Already installed');
  const collectionAdds = collectionChanges.some(entry => entry.status === 'New');
  const publishImport = collectionVisibility === 'shared' && !!cloud.account;
  const oldIds = currentRevision ? ids(currentRevision) : new Set<string>();
  const newIds = pending ? ids(pending) : new Set<string>();
  const kept = [...newIds].filter(id => oldIds.has(id)).length;
  const masteryKey = (packId: string, subtopicId: string) => `${packId}/${subtopicId}`;
  const getMastery = (topic: Topic, sectionId: string) => mastery(topic, sectionId, data.events,
    data.settings.mastery?.[masteryKey(topic.id, sectionId)]);
  function countsFor(topics: Topic[]) {
    const counts = { New: 0, Shaky: 0, Solid: 0, Mastered: 0 };
    for (const topic of topics) for (const section of topic.manifest.subtopics) counts[getMastery(topic, section.id)]++;
    return counts;
  }
  const dueFor = (topics: Topic[]) => due.filter(item => topics.some(topic => item.packId === topic.id)).length;
  const sectionCount = (topics: Topic[]) => topics.reduce((total, topic) => total + topic.manifest.subtopics.length, 0);
  const plural = (amount: number, singular: string) => `${amount} ${singular}${amount === 1 ? '' : 's'}`;

  async function importPack(chosen: File) {
    await run(async () => {
      const [archive, current] = await Promise.all([
        readStudyArchive(chosen) as Promise<{ kind: 'pack'; pack: StudyPack } | StudyCollection>, library(),
      ]);
      if (archive.kind === 'collection') {
        setDestination(archive.project);
        setCollectionVisibility('private');
        setPendingCollection(archive);
        return;
      }
      const { pack } = archive;
      const previous = current.topics.find(item => item.id === pack.manifest.pack_id);
      if (previous?.revision === pack.manifest.revision) { setNote('That revision is already in your library.'); return; }
      if (previous && previous.revision > pack.manifest.revision) throw new Error('This file is older than your installed revision.');
      const existing = current.projects.find(item => item.id === previous?.projectId) ?? selectedProject
        ?? current.projects.find(item => item.title === pack.manifest.project);
      setDestination(existing?.title ?? pack.manifest.project ?? 'My studies');
      setSubject(previous?.subject ?? pack.manifest.subject);
      setEditingPlacement(false);
      setPending(pack);
    });
  }
  function importFile(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (chosen) void importPack(chosen);
  }
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const read = async () => {
      try {
        const pack = await NativeFiles.takePack();
        if (pack.name && pack.data) {
          const binary = atob(pack.data);
          await importPack(new File([Uint8Array.from(binary, char => char.charCodeAt(0))], pack.name));
        }
      } catch (error) { setError(message(error)); }
    };
    void read();
    const handle = NativeFiles.addListener('packAvailable', () => { void read(); });
    return () => { void handle.then(listener => listener.remove()); };
  }, []);
  function connect(account: Account, copy: boolean) {
    setOpenStudy(false); setCompleted(undefined); setProjectId(''); setPackId(''); setHomeScope('');
    setStudyLibrary(undefined); setBookmarkNote(undefined);
    return cloud.connect(account, copy);
  }
  async function disconnect(keepCopy: boolean) {
    if (keepCopy) await applyRecords((await snapshot()).filter(item => item.key !== 'sessions/active'), 'revisit-study', true);
    await completeSetup('revisit-study');
    setOpenStudy(false); setCompleted(undefined); setProjectId(''); setPackId(''); setHomeScope('');
    setStudyLibrary(undefined); setBookmarkNote(undefined); setGuide('done');
    cloud.disconnect();
  }
  function finishSetup(withSample = false) {
    void run(async () => {
      if (withSample) {
        const pack: StudyPack = { manifest: sampleManifest as StudyPack['manifest'], assets: {} };
        const title = pack.manifest.project!;
        const project = data.projects.find(item => item.title === title) ?? { id: crypto.randomUUID(), title };
        await install(pack, project, pack.manifest.subject);
        openTopic({ ...pack, id: pack.manifest.pack_id, projectId: project.id, subject: pack.manifest.subject,
          revision: pack.manifest.revision, practice: true, addedAt: Date.now() });
      }
      await completeSetup();
      setGuide('done');
    });
  }
  function exportBackup() {
    void run(async () => {
      const backup = JSON.stringify({ version: 1, records: await snapshot() });
      const name = `revisit-backup-${new Date().toISOString().slice(0, 10)}.json`;
      if (Capacitor.isNativePlatform()) { await NativeFiles.saveBackup({ name, data: backup }); return; }
      download(new Blob([backup], { type: 'application/json' }), name);
    });
  }
  function restoreBackup(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.currentTarget.files?.[0]; event.currentTarget.value = '';
    if (!chosen) return;
    void run(async () => {
      if (chosen.size > 100 * 1024 * 1024) throw new Error('This backup exceeds 100 MB.');
      const backup = JSON.parse(await chosen.text());
      if (backup.version !== 1 || !Array.isArray(backup.records)) throw new Error('This is not a Revisit backup.');
      await applyRecords(backup.records.map(verifyRecord), undefined, true);
      setNote('Backup merged. Existing library records and progress were kept.');
      if (cloud.account) await cloud.sync().catch(() => {});
    });
  }
  function confirmImport(event: FormEvent) {
    event.preventDefault();
    if (!pending || !destination.trim()) return;
    void run(async () => {
      const title = destination.trim();
      const project = data.projects.find(item => item.title.toLocaleLowerCase() === title.toLocaleLowerCase())
        ?? { id: crypto.randomUUID(), title };
      await install(pending, project, subject.trim() || 'General');
      if (setup !== 'done') { await completeSetup(); setGuide('done'); }
      setPending(undefined); setProjectId(project.id); setPackId(pending.manifest.pack_id); setLibraryScope('projects'); setTab('Library');
      setNote(currentRevision ? 'Revision installed. Existing study history is preserved.' : 'Study pack added to your library.');
    });
  }
  function confirmCollection(event: FormEvent) {
    event.preventDefault();
    if (!pendingCollection || (!collectionChanges.length && !publishImport) || (collectionAdds && !destination.trim())) return;
    void run(async () => {
      const title = destination.trim();
      const project = data.projects.find(item => item.title.toLocaleLowerCase() === title.toLocaleLowerCase())
        ?? { id: crypto.randomUUID(), title };
      const publication = publishImport ? {
        id: `import-${crypto.randomUUID()}`, title: pendingCollection.title.slice(0, 120),
        author: cloud.account?.name ?? '', description: '', project: title.slice(0, 120),
        packs: collectionPreview.map(({ pack, installed }) =>
          `packs/${pack.manifest.pack_id}/${Math.max(pack.manifest.revision, installed?.revision ?? 0)}`),
      } : undefined;
      await installPacks(collectionChanges, project, true, publication);
      if (setup !== 'done') { await completeSetup(); setGuide('done'); }
      setPendingCollection(undefined);
      setProjectId(collectionAdds ? project.id : collectionPreview.find(entry => entry.installed)?.installed?.projectId ?? '');
      setPackId(''); setLibraryScope('projects'); setTab('Library');
      setNote(publication ? 'Saved locally. Revisit will publish it to your server when it can sync.' :
        `${plural(collectionChanges.length, 'pack')} installed privately.`);
    });
  }
  function exportCollection(project: Project, topics: Topic[], title = project.title) {
    void run(async () => {
      const ordered = [...topics].sort((a, b) => a.subject.localeCompare(b.subject) ||
        (a.manifest.order ?? a.addedAt) - (b.manifest.order ?? b.addedAt));
      await saveCollection(title, project.title, ordered.map(topic => ({ pack: topic, subject: topic.subject })));
    });
  }
  function begin(topic: Topic, subtopicId: string, longer = false, queue: Ref[] = [], mode: Session['mode'] = 'focus', itemId?: string, vignetteId?: string) {
    const section = topic.manifest.subtopics.find(item => item.id === subtopicId);
    if (!section) return false;
    let steps = stepsFor(topic.manifest, section, longer);
    if (mode === 'shuffle') {
      const cards = [...(topic.manifest.recall ?? [])].map(item => ({ phase: 'Recall' as const, id: item.id }));
      for (let i = cards.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]];
      }
      steps = cards;
    }
    if (mode === 'test') steps = allQuestions(topic.manifest)
      .filter(({vignette}) => !vignetteId || vignette?.id === vignetteId)
      .map(({ question }) => ({ phase: 'Question', id: question.id }));
    if (itemId) {
      const question = allQuestions(topic.manifest).find(({ question }) => question.id === itemId);
      steps = [{ phase: question ? 'Question' : 'Recall', id: itemId }];
    }
    if (!steps.length) { setNote('This topic has no material for that study mode.'); return false; }
    if (lock.current || (active && !openStudy && !window.confirm('Start a new session? Your previous answers will stay in your history.'))) return false;
    void run(async () => {
      await saveSession({ id: crypto.randomUUID(), packId: topic.id, revision: topic.revision, subtopicId,
        index: 0, steps, answers: {}, results: [], longer, mode, queue });
      setCompleted(undefined); setReminderPrompt(false); setOpenStudy(true);
    });
    return true;
  }
  function rate(itemId: string, subtopicId: string, kind: Result['kind'], rating: Rating, answer: string) {
    if (!active || !activeStep || !activeTopic || active.answers[answerKey(activeStep)] !== undefined) return;
    const result: Result = { id: crypto.randomUUID(), at: Date.now(), packId: activeTopic.id, subtopicId, itemId, kind, rating };
    void run(async () => {
      await saveSession({ ...active, answers: { ...active.answers, [answerKey(activeStep)]: answer }, results: [...active.results, result.id] }, result);
      haptic(data.settings.haptics, 'acknowledge');
    });
  }
  function next() {
    if (!active) return;
    void run(async () => {
      if (active.index + 1 < active.steps.length) { await saveSession({ ...active, index: active.index + 1,
        deadline: active.testOptions?.seconds ? Date.now() + active.testOptions.seconds * 1000 : undefined }); return; }
      await saveSession(null); setCompleted(active); setOpenStudy(false);
      haptic(data.settings.haptics, 'complete');
      if (nativeStudyAvailable && !data.settings.reminderPromptSeen) {
        setReminderPrompt(true);
        await saveSettings({ ...data.settings, reminderPromptSeen: true });
      }
    });
  }
  function openTopic(topic: Topic) { setProjectId(topic.projectId); setPackId(topic.id); setLibraryScope('projects'); navigate('Library'); }
  function practiceTopic(topic: Topic, mode: 'shuffle' | 'test') {
    setPracticeSetup({ mode, scope: `pack/${topic.id}` });
  }
  function startPractice(steps: Step[], options?: TestOptions) {
    const first = steps[0];
    if (!practiceSetup || !first?.packId || !first.revision || !first.subtopicId) return;
    if (active && !window.confirm('Start a new session? Your previous answers will stay in your history.')) return;
    const session: Session = { id: crypto.randomUUID(), packId: first.packId, revision: first.revision, subtopicId: first.subtopicId,
      mode: practiceSetup.mode, longer: false, index: 0, steps, answers: {}, results: [], testOptions: options,
      deadline: options?.seconds ? Date.now() + options.seconds * 1000 : undefined };
    void run(async () => { await saveSession(session); setCompleted(undefined); setPracticeSetup(undefined); setOpenStudy(true); });
  }
  function projectForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = String(new FormData(event.currentTarget).get('project') ?? '').trim();
    if (!title) return;
    void run(async () => {
      const project: Project = data.projects.find(item => item.title.toLocaleLowerCase() === title.toLocaleLowerCase())
        ?? { id: crypto.randomUUID(), title };
      await saveProject(project); setProjectId(project.id); setPackId(''); setNewProject(false); setLibraryScope('projects'); setTab('Library');
    });
  }
  const phaseActions = (topic: Topic) => <div className="topic-actions">
    <button className="primary" onClick={() => begin(topic, topic.manifest.subtopics[0].id, false,
      topic.manifest.subtopics.slice(1).map(section => ({ packId: topic.id, subtopicId: section.id })))}>Study in order</button>
    <button className="outline" disabled={!topic.manifest.recall?.length} onClick={() => practiceTopic(topic, 'shuffle')}>Shuffle</button>
    <button className="outline" disabled={!allQuestions(topic.manifest).length} onClick={() => practiceTopic(topic, 'test')}>Test</button>
  </div>;
  const topicDetail = selectedTopic && <section className="topic-detail">
    <p className="context">{selectedProject?.title} <ChevronRight size={13}/> {selectedTopic.subject}</p>
    <h1>{selectedTopic.manifest.title}</h1>
    <p className="muted meta">Revision {selectedTopic.revision}{selectedTopic.manifest.source && ` · pp. ${selectedTopic.manifest.source.pdf_pages.join('–')}`}</p>
    {phaseActions(selectedTopic)}
    <div className="subtopics" aria-label="Subtopics">{selectedTopic.manifest.subtopics.map((section, index) => {
      const stages = phaseNames(selectedTopic, section.id);
      const recalls = (selectedTopic.manifest.recall ?? []).filter(item => item.subtopic_id === section.id).length;
      const questions = allQuestions(selectedTopic.manifest).filter(({question}) => question.subtopic_id === section.id).length;
      const dueCount = due.filter(item => item.packId === selectedTopic.id && item.subtopicId === section.id).length;
      const labels = [...stages.filter(phase => phase === 'Explain' || phase === 'Example'), ...(recalls ? [`${recalls} recall`] : []), ...(questions ? [plural(questions, 'question')] : [])];
      return <button className={`subtopic-card ${dueCount ? 'subtopic-due' : ''}`} key={section.id} disabled={!stages.length} onClick={() => begin(selectedTopic, section.id)}>
        <span className="subtopic-number">{index + 1}</span><span className="subtopic-copy"><strong>{section.title}</strong>
          <span className="tag-list">{labels.map(label => <span className="pill" key={label}>{label}</span>)}
          {!!dueCount && <span className="pill revisit">{dueCount} to revisit</span>}</span></span><MasteryChip level={getMastery(selectedTopic, section.id)}/>
      </button>;
    })}</div>
  </section>;
  const projectPacks = selectedProject ? data.topics.filter(topic => topic.projectId === selectedProject.id) : [];
  const projectTopics = selectedProject && <section className="project-topics">
    <div className="surface project-overview"><p className="muted">{plural(projectPacks.length, 'pack')} · {plural(sectionCount(projectPacks), 'subtopic')} · {dueFor(projectPacks)} to revisit</p>
      <MasteryBar counts={countsFor(projectPacks)} label/>
      {!!projectPacks.length && <button className="plain collection-export" disabled={working} onClick={() => exportCollection(selectedProject, projectPacks)}>
        <Download size={16}/> Export project ZIP</button>}</div>
    {[...new Set([...(selectedProject.subjects ?? []), ...projectPacks.map(topic => topic.subject)])].map(group => {
      const topics = projectPacks.filter(topic => topic.subject === group).sort((a, b) => (a.manifest.order ?? a.addedAt) - (b.manifest.order ?? b.addedAt));
      return <details className="subject" key={group} open>
        <summary><span><strong>{group}</strong><small>{plural(topics.length, 'topic')} · {plural(sectionCount(topics), 'subtopic')}</small></span>
          <span className="subject-mastery"><MasteryBar counts={countsFor(topics)}/></span><ChevronRight size={17}/></summary>
        {!topics.length && <p className="muted">No packs in this subject.</p>}
        {topics.map(topic => <button className={`subject-pack ${topic.id === packId ? 'row-selected' : ''}`} key={topic.id} onClick={() => setPackId(topic.id)}>
          <BookOpen size={17}/><span><strong>{topic.manifest.title}</strong><small>{plural(topic.manifest.subtopics.length, 'subtopic')} · {topic.manifest.recall?.length ?? 0} recall · {plural(allQuestions(topic.manifest).length, 'question')}</small></span><ChevronRight size={17}/>
        </button>)}
        {!!topics.length && <button className="plain subject-export collection-export" disabled={working} aria-label={`Export ${group} ZIP`}
          onClick={() => exportCollection(selectedProject, topics, group)}><Download size={16}/> Export subject ZIP</button>}
      </details>;
    })}
    {!projectPacks.length && !(selectedProject.subjects?.length) && <div className="surface empty-state"><BookOpen size={20}/><h2>No study packs yet</h2><p>Import a study pack to add your first topic.</p></div>}
    <button className="outline wide new-project" onClick={() => setNewSubject(true)}><Plus size={17}/>New subject</button>
  </section>;

  const justFinished = completed && data.events.filter(item => completed.results.includes(item.id));
  const testsBySubtopic = new Map<string, Result[]>();
  for (const item of justFinished || []) {
    const key = `${item.packId}/${item.subtopicId}`;
    testsBySubtopic.set(key, [...(testsBySubtopic.get(key) ?? []), item]);
  }
  const finishedPack = completed && pinnedTopic(data.topics, data.revisions, completed);
  const finishedSection = finishedPack && completed && finishedPack.manifest.subtopics.find(section => section.id === completed.subtopicId);
  const summaryGroups = [
    { title: 'Understood', items: justFinished ? justFinished.filter(item => item.kind === 'recall' && item.rating === 'got') : [] },
    { title: 'Can apply', items: justFinished ? justFinished.filter(item => item.kind === 'question' && item.rating === 'got') : [] },
    { title: 'Revisit', items: justFinished ? justFinished.filter(item => item.rating !== 'got') : [] },
  ];
  function summaryDetails(item: Result) {
    const step = completed?.steps.find(step => 'id' in step && step.id === item.itemId && (step.packId ?? completed.packId) === item.packId);
    const pack = data.revisions.get(`${item.packId}/${step?.revision ?? completed?.revision}`) ?? data.topics.find(topic => topic.id === item.packId);
    const question = item.kind === 'question' && pack ? allQuestions(pack.manifest).find(({question}) => question.id === item.itemId)?.question : undefined;
    const recall = item.kind === 'recall' ? pack?.manifest.recall?.find(candidate => candidate.id === item.itemId) : undefined;
    const task = question ?? recall;
    return { pack, task, question, recall, block: task && pack ? findBlock(pack.manifest, task.feedback_block_id) : undefined,
      answer: step && completed ? completed.answers[answerKey(step)] : undefined };
  }
  function overrideMastery(topic: Topic, id: string, change: number) {
    const level = levels[Math.min(3, Math.max(0, levels.indexOf(getMastery(topic, id)) + change))];
    void run(() => saveSettings({ ...data.settings, mastery: { ...data.settings.mastery,
      [masteryKey(topic.id, id)]: { level, at: Date.now() } } }));
  }
  const revisitRows = practiceDue.map(item => {
    const topic = data.topics.find(topic => topic.id === item.packId)!;
    return <button className="row" key={item.id} onClick={() => begin(topic, item.subtopicId, false, [], 'focus', item.itemId)}>
      <span><strong>{topic.manifest.subtopics.find(section => section.id === item.subtopicId)?.title}</strong><small>{topic.subject} · {item.kind}</small></span>
      <span className="pill revisit">{item.rating === 'partly' ? 'Partly' : 'Missed'}</span><ChevronRight size={16}/>
    </button>;
  });
  const errorToast = error && <div className="toast error" role="alert">{error}<button className="icon-button" aria-label="Dismiss error" onClick={() => setError('')}><X size={19}/></button></div>;
  const bookmarkToast = bookmarkNote && <div className="toast bookmark-toast" role="status">
    <span>{bookmarkNote.saved ? 'Saved for later' : 'Bookmark removed'}</span>
    <button className="plain" onClick={() => changeBookmark(bookmarkNote.bookmark, !bookmarkNote.saved)}>Undo</button></div>;
  return <>
    {!studyLibrary && (errorToast || bookmarkToast)}
    {note && !openStudy && <div className="toast" role="status">{note}<button className="icon-button" aria-label="Dismiss notification" onClick={() => setNote('')}><X size={19}/></button></div>}
    {setup !== 'done'
      ? <main className="page onboarding"><span className="brand-word"><img className="light-logo" src="/brand/wordmark-light.svg" alt="Revisit"/><img className="dark-logo" src="/brand/wordmark-dark.svg" alt="Revisit"/></span>
        {setup === 'choice' ? <>
        <h1>Where your data lives</h1><p className="muted">Choose where to save your packs and study progress.</p>
        <button className="surface mode-choice" disabled={working} onClick={() => setGuide('ready')}><span className="sage-icon"><Smartphone size={22}/></span>
          <span><strong>On this device</strong><small>Study offline. No account needed.</small></span><ChevronRight size={18}/></button>
        <button className="surface mode-choice" disabled={working} onClick={() => setGuide('server')}><span className="sage-icon"><Cloud size={22}/></span>
          <span><strong>Connect a server</strong><small>Sync across devices and share collections.</small></span><ChevronRight size={18}/></button></>
        : setup === 'server' ? <>
          <h1>Connect to Revisit</h1><p className="muted">Enter your Revisit server address. The server controls who can create an account.</p>
          <ServerConnection account={null} address={location.protocol === 'https:' ? location.origin : undefined}
            onConnect={async (account, copy) => {
              await completeSetup();
              await connect(account, copy); setGuide('ready');
            }} onCancel={() => setGuide('choice')}/>
        </> : <>
          <h1>{data.topics.length ? 'Your library is ready' : 'Start with a study pack'}</h1>
          <p className="muted">{data.topics.length ? 'Open an existing topic or add a ZIP to your library.'
            : 'Import a Revisit ZIP with your own material, or try a short sample covering explanation, a worked example, recall, and a quiz.'}</p>
          <div className="onboarding-actions">
            <button className="primary wide" disabled={working} onClick={() => data.topics.length ? finishSetup() : file.current?.click()}>
              {data.topics.length ? 'Continue to Revisit' : 'Import a ZIP'}<ArrowRight size={18}/></button>
            {data.topics.length ? <button className="outline wide" onClick={() => file.current?.click()}>Import a ZIP</button>
              : <><button className="outline wide" disabled={working} onClick={() => finishSetup(true)}>Try the sample pack</button>
                <button className="plain" disabled={working} onClick={() => finishSetup()}>Skip for now</button></>}
          </div>
        </>}
      </main>
      : openStudy && active && activeTopic ? <Study key={`${active.id}/${active.index}`} session={active} pack={activeTopic} onLeave={() => setOpenStudy(false)} onNext={next} onRate={rate} saving={working} bookmarkFor={bookmarkFor}/> :
      completed ? <main className="summary page"><button className="icon-button screen-close" aria-label="Close summary" onClick={() => navigate('Home')}><X size={21}/></button>
        <p className="kicker">Session complete</p><h1>{completed.mode === 'focus' && finishedSection ? finishedSection.short_title ?? finishedSection.title : completed.mode === 'test' ? 'Test results' : 'Shuffle results'}</h1>
        <p className="muted">{completed.mode === 'test' && justFinished?.length
          ? `${justFinished.filter(item => item.rating === 'got').length} of ${justFinished.length} correct`
          : `${plural(justFinished ? justFinished.filter(item => item.kind === 'recall').length : 0, 'recall prompt')} · ${plural(justFinished ? justFinished.filter(item => item.kind === 'question').length : 0, 'question')}`}</p>
        {completed.mode === 'test' && !!justFinished?.length && <div className="surface summary-card test-scores"><h2>Score by subtopic</h2>
          {[...testsBySubtopic].map(([key, items]) => {
            const [pack, section] = key.split('/');
            return <div className="section-head" key={key}><span>{data.topics.find(topic => topic.id === pack)?.manifest.subtopics.find(subtopic => subtopic.id === section)?.title ?? section}</span>
              <strong>{items?.filter(item => item.rating === 'got').length} / {items?.length}</strong></div>;
          })}</div>}
        <div className="summary-groups">{summaryGroups.filter(group => group.items.length).map(group => <section className={`surface summary-card ${group.title === 'Revisit' ? 'summary-revisit' : ''}`} key={group.title}>
          <div className="section-head"><h2><i className="status-dot"/>{group.title}</h2><small>{group.items.length}</small></div>
          {group.title === 'Revisit' && <p className="summary-note">{plural(group.items.length, 'item')} added to your review list.</p>}
          <ul>{group.items.map(item => <li key={item.id}><button className="summary-link" onClick={() => setSummaryItem(item)}>
            {summaryDetails(item).task?.prompt ?? item.itemId}<ChevronRight size={15}/></button></li>)}</ul>
        </section>)}</div>
        {completed.mode === 'focus' && finishedPack && finishedSection && !!justFinished?.length && <div className="mastery-edit"><div><strong>Mastery</strong><small>Suggested from your answers.</small></div>
          <div className="segmented"><button aria-label="Lower mastery" disabled={working || getMastery(finishedPack, finishedSection.id) === 'New'} onClick={() => overrideMastery(finishedPack, finishedSection.id, -1)}><Minus size={16}/></button>
            <MasteryChip level={getMastery(finishedPack, finishedSection.id)}/><button aria-label="Raise mastery" disabled={working || getMastery(finishedPack, finishedSection.id) === 'Mastered'} onClick={() => overrideMastery(finishedPack, finishedSection.id, 1)}><Plus size={16}/></button></div></div>}
        {completed.queue?.[0] && (() => { const [first, ...rest] = completed.queue; const topic = data.topics.find(topic => topic.id === first.packId); return topic && <button className="primary wide" onClick={() => begin(topic, first.subtopicId, false, rest)}>Next subtopic <ArrowRight size={18}/></button>; })()}
        {reminderPrompt && <section className="reminder-prompt surface"><Bell size={19}/><div><h2>Make time to revisit</h2>
          <p className="muted">Choose when you’d like an optional study reminder.</p>
          <div className="server-actions"><button className="outline" onClick={() => { navigate('You'); setOpenReminders(true); }}>Set a reminder</button>
            <button className="plain" onClick={() => setReminderPrompt(false)}>Skip</button></div></div></section>}
        <button className="outline wide" onClick={() => navigate('Home')}>Back to Home</button>
      </main> :
      <div className="shell">
        <aside className="nav-shell"><picture className="rail-brand"><img src="/brand/icon.png" alt="Revisit"/></picture><nav aria-label="Main navigation">
          {tabs.map(({ label, icon: Icon }) => <button key={label} aria-current={tab === label ? 'page' : undefined} onClick={() => navigate(label)}><Icon size={21}/><span>{label}</span></button>)}
        </nav></aside>
        <main className={`page ${tab === 'Library' && selectedProject ? 'library-page' : ''}`}>
          {tab === 'Home' && <>
            <header className="top"><span className="brand-word" aria-label="Revisit"><img className="light-logo" src="/brand/wordmark-light.svg" alt="Revisit"/><img className="dark-logo" src="/brand/wordmark-dark.svg" alt="Revisit"/></span><span className="local">{cloud.account ? cloud.syncing ? 'Syncing…' : 'Server mode' : 'On this device'}</span></header>
            {!!data.projects.length && <div className="chips" aria-label="Project filter">
              <button aria-pressed={!homeScope} onClick={() => setHomeScope('')}>All</button>
              {data.projects.map(project => <button key={project.id} aria-pressed={homeScope === project.id} onClick={() => setHomeScope(project.id)}><i className="status-dot"/>{project.title}</button>)}
            </div>}
            <section className="next-card">
              <div className="section-head"><span className="kicker">{activeTopic ? 'Continue studying' : 'Next up'}</span>{estimatedMinutes > 0 && <span className="estimate">≈ {estimatedMinutes} min</span>}</div>
              {activeTopic && active ? <><p className="context"><i className="status-dot"/>{data.projects.find(project => project.id === activeTopic.projectId)?.title} · {activeTopic.subject}</p>
                <h1>{active.mode === 'test' ? 'Test in progress' : active.mode === 'shuffle' ? 'Shuffle in progress'
                  : activeTopic.manifest.subtopics.find(section => section.id === active.subtopicId)?.title}</h1>
                <StageStrip phases={[...new Set(active.steps.map(step => step.phase))]} active={active.steps[active.index].phase}/>
                <button className="primary wide" onClick={() => setOpenStudy(true)}>Resume session <ArrowRight size={19}/></button></>
                : recommended && subtopic ? <><p className="context"><i className="status-dot"/>{data.projects.find(project => project.id === recommended.projectId)?.title} · {recommended.subject}</p><h1>{subtopic.title}</h1>
                <MasteryChip level={getMastery(recommended, subtopic.id)} inline/>
                <StageStrip phases={phaseNames(recommended, subtopic.id)} active=""/><div className="next-actions">
                  <button className="primary" onClick={() => begin(recommended, subtopic.id)}>Start session <ArrowRight size={19}/></button>
                  {longerAvailable && <button className="outline" onClick={() => begin(recommended, subtopic.id, true)}>Longer</button>}
                </div></> : <><h1>{loaded ? 'What are you studying?' : 'Opening your library…'}</h1>
                <p className="muted">Add a study pack to start revising one subtopic at a time.</p>
                {loaded && <div className="next-actions"><button className="primary" onClick={() => file.current?.click()}>Import a pack<Plus size={18}/></button>
                  <button className="outline" onClick={() => setNewProject(true)}>New project</button></div>}</>}
            </section>
            <section className="home-section"><div className="section-head"><h2>Due for review</h2><button className="plain" onClick={() => { navigate('Practice'); setPracticeId(''); setShowRevisit(true); }}>See all</button></div>
              {homeDueGroups.size ? [...homeDueGroups.values()].slice(0, 2).map(group => {
                const [item] = group;
                const topic = data.topics.find(topic => topic.id === item.packId)!;
                const recallCount = group.filter(entry => entry.kind === 'recall').length;
                const questionCount = group.length - recallCount;
                return <button className="row" key={item.id} onClick={() => begin(topic, item.subtopicId, group.length > 1, [], 'focus', group.length === 1 ? item.itemId : undefined)}>
                  <span><strong>{topic.manifest.subtopics.find(section => section.id === item.subtopicId)?.title}</strong><small>{[
                    data.projects.find(project => project.id === topic.projectId)?.title, recallCount && `${recallCount} recall`,
                    questionCount && plural(questionCount, 'question')].filter(Boolean).join(' · ')}</small></span><MasteryChip level={getMastery(topic, item.subtopicId)}/></button>;
              }) : <p className="muted">Missed questions and recall prompts will appear here.</p>}
            </section>
            {recommended && <div className="quick-grid"><button disabled={!recommended.manifest.recall?.length} onClick={() => practiceTopic(recommended, 'shuffle')}><Shuffle size={21}/><strong>Shuffle recall</strong><small>{plural(recommended.manifest.recall?.length ?? 0, 'prompt')}</small></button>
              {(() => {
                const vignette = recommended.manifest.vignettes?.[0];
                return <button disabled={!allQuestions(recommended.manifest).length} onClick={() => vignette
                  ? begin(recommended, vignette.questions[0].subtopic_id, false, [], 'test', undefined, vignette.id)
                  : practiceTopic(recommended, 'test')}>
                  <FileText size={21}/><strong>{vignette?.title ?? 'Practice questions'}</strong>
                  <small>{vignette ? `Vignette · ${plural(vignette.questions.length, 'question')}` : plural(allQuestions(recommended.manifest).length, 'question')}</small>
                </button>;
              })()}</div>}
          </>}
          {tab === 'Library' && <>
            <header className={`top library-top ${selectedTopic ? 'topic-head' : ''}`}>{selectedProject && <button className="icon-button" aria-label="Back" onClick={() => packId ? setPackId('') : setProjectId('')}><ArrowLeft size={20}/></button>}
              <h1>{selectedTopic ? <span className="sr-only">Topic</span> : selectedProject?.title ?? 'Library'}</h1>
              <button className="icon-button library-search-button" aria-label="Search study packs" onClick={() => setStudyLibrary('search')}><Search size={21}/></button>
              {selectedTopic ? <button className="icon-button" aria-label="Topic options" onClick={() => setMoving(true)}><MoreHorizontal size={21}/></button>
                : <button className="primary icon-button add-pack" aria-label="Import a pack" onClick={() => file.current?.click()}><Plus size={20}/></button>}</header>
            {selectedProject ? <div className={`library-layout ${selectedTopic ? 'topic-open' : ''}`}>{projectTopics}{topicDetail}</div>
              : <><div className="segmented library-tabs" aria-label="Library view">
                <button aria-pressed={libraryScope === 'projects'} onClick={() => setLibraryScope('projects')}>My projects</button>
                <button aria-pressed={libraryScope === 'shared'} onClick={() => setLibraryScope('shared')}>Shared collections</button></div>
              {libraryScope === 'shared' ? <Collections key={cloud.account?.id ?? 'local'} account={cloud.account} topics={data.topics}
                projects={data.projects} onConnect={() => { navigate('You'); setOpenStorage(true); }} onSync={() => cloud.sync()}
                publications={data.publications} publishing={cloud.syncing}
                onCancelPublication={id => void run(() => removePublication(id))}
                onRetryPublication={item => void run(async () => {
                  await savePublication({ ...item, error: undefined });
                  void cloud.sync().catch(() => {});
                })}
                onImport={() => file.current?.click()} onExport={saveCollection}
                onInstalled={project => { refresh(); setProjectId(project.id); setPackId(''); setLibraryScope('projects'); if (cloud.account) void cloud.sync().catch(() => {}); }}/>
                : <><button className="row saved-library-row" onClick={() => setStudyLibrary('saved')}>
                  <BookmarkIcon size={18}/><span><strong>Saved for later</strong>{!!data.bookmarks.length && <small>{plural(data.bookmarks.length, 'item')}</small>}</span><ChevronRight size={18}/>
                </button>{data.projects.map(project => { const topics = data.topics.filter(topic => topic.projectId === project.id);
                  return <button className="project-card" key={project.id} onClick={() => setProjectId(project.id)}>
                    <span className="section-head"><span className="project-title"><i className="status-dot"/><strong>{project.title}</strong></span><ChevronRight size={17}/></span>
                    <small>{plural(new Set(topics.map(topic => topic.subject)).size, 'subject')} · {plural(topics.length, 'pack')} · {plural(sectionCount(topics), 'subtopic')}</small>
                    <MasteryBar counts={countsFor(topics)}/><span className="project-note">{dueFor(topics) ? <em>{dueFor(topics)} to revisit</em> : topics.length ? 'Ready to study' : 'No study packs yet'}</span>
                  </button>;
                })}
                <button className="outline wide new-project" onClick={() => setNewProject(true)}><Plus size={17}/>New project</button>
                {!!data.topics.length && <section className="home-section"><h2 className="section-title">Recently added</h2>{[...data.topics].sort((a,b) => b.addedAt-a.addedAt).slice(0,3).map(topic =>
                  <button className="row" key={topic.id} onClick={() => openTopic(topic)}><span><strong>{topic.manifest.title}</strong><small>{topic.subject}</small></span><ChevronRight size={19}/></button>)}</section>}
                </>}
              </>}
          </>}
          {tab === 'Practice' && <>
            <header className="top library-top">{showRevisit && <button className="icon-button" aria-label="Back to Practice" onClick={() => setShowRevisit(false)}><ArrowLeft size={20}/></button>}
              <h1>{showRevisit ? 'Revisit list' : 'Practice'}</h1></header>
            {showRevisit ? <>
              <p className="muted">{plural(practiceDue.length, 'item')} to revisit</p>
              {practiceDue.length ? revisitRows : <div className="surface empty-state"><h2>Nothing to revisit yet</h2><p>Missed questions and shaky recall will appear here.</p></div>}
            </> : <div className="practice-layout">
              {!!data.topics.length && <label className="scope-picker surface"><span>Scope</span>
                <select value={practiceTopicSelection?.id ?? ''} onChange={event => setPracticeId(event.target.value)}>
                  {data.topics.map(topic => <option value={topic.id} key={topic.id}>{topic.manifest.title}</option>)}
                </select></label>}
              <button className="review-card" onClick={() => setShowRevisit(true)}>
                <span className="review-count">{practiceDue.length}</span><span><strong>Revisit list</strong>
                  <small>{practiceDue.length ? 'Missed questions and shaky recall' : 'No items to revisit yet'}</small></span><ChevronRight size={19}/>
              </button>
              <button className="surface practice-card" disabled={!data.topics.some(topic => topic.practice && (topic.manifest.recall?.length || allQuestions(topic.manifest).length))}
                onClick={() => setPracticeSetup({ mode: 'shuffle', scope: practiceId ? `pack/${practiceId}` : 'all' })}>
                <span className="practice-card-heading"><span className="sage-icon"><Shuffle size={19}/></span><strong>Shuffle</strong><small>{practiceRecallCount} recall</small></span>
                <span className="muted">Quick recall cards. Reveal the answer and rate how close you were.</span>
                <span className="tag-list"><span className="pill">Recall</span></span>
              </button>
              <button className="surface practice-card" disabled={!data.topics.some(topic => topic.practice && allQuestions(topic.manifest).length)}
                onClick={() => setPracticeSetup({ mode: 'test', scope: practiceId ? `pack/${practiceId}` : 'all' })}>
                <span className="practice-card-heading"><span className="sage-icon"><SquareCheckBig size={19}/></span><strong>Test</strong><small>{plural(practiceQuestionCount, 'question')}</small></span>
                <span className="muted">Answer graded questions and review the reasoning after each one.</span>
                <span className="tag-list"><span className="pill">Multiple choice</span><span className="pill">Numeric</span><span className="pill">Vignettes</span></span>
              </button>
            </div>}
          </>}
          {tab === 'You' && <>
            <header className="top"><h1>You</h1></header>
            <ServerSettings account={cloud.account} status={cloud.status} syncing={cloud.syncing} startOpen={openStorage}
              onConnect={connect} onDisconnect={disconnect} onSync={() => { void cloud.sync().catch(() => {}); }}/>
            {cloud.account && <AccountProfile key={`${cloud.account.server}/${cloud.account.id}`} account={cloud.account} onUpdate={cloud.replaceIdentity}/>}
            <ReminderSettings startOpen={openReminders}/>
            {nativeStudyAvailable && <section className="setting"><h2 className="kicker">Haptic feedback</h2>
              <div className="haptic-controls"><div className="segmented" aria-label="Haptic feedback">
                <button aria-pressed={data.settings.haptics === false} onClick={() => void run(() => saveSettings({ ...data.settings, haptics: false }))}>Off</button>
                <button aria-pressed={data.settings.haptics !== false} onClick={() => void run(async () => {
                  await saveSettings({ ...data.settings, haptics: true }); haptic(true, 'acknowledge');
                })}>Subtle</button></div>
                <button className="plain" disabled={data.settings.haptics === false} onClick={() => haptic(true, 'acknowledge')}>Try it</button>
              </div></section>}
            <section className="setting"><h2 className="kicker">Appearance</h2><div className="segmented">{(['system','light','dark'] as const).map(theme =>
              <button key={theme} aria-pressed={theme === data.settings.theme} onClick={() => void run(() => saveSettings({ ...data.settings, theme }))}>{theme}</button>)}</div>
              <label className="field">Reading size · {data.settings.textSize}px <input type="range" min="15" max="23" value={data.settings.textSize} onChange={event => {
                const settings = { ...data.settings, textSize: Number(event.target.value) };
                setData({ ...data, settings }); void saveSettings(settings).catch(error => setError(message(error)));
              }}/></label></section>
            <section className="setting"><h2 className="kicker">Data</h2>
              <button className="row" onClick={exportBackup}><span>Export library and progress</span><ChevronRight size={18}/></button>
              <button className="row" onClick={() => backupFile.current?.click()}><span>Restore a backup</span><ChevronRight size={18}/></button>
            </section>
          </>}
        </main>
      </div>}
    {studyLibrary && <StudyLibrary mode={studyLibrary} topics={data.topics} projects={data.projects} bookmarks={data.bookmarks} revisions={data.revisions}
      onClose={() => { setStudyLibrary(undefined); setBookmarkNote(undefined); }} bookmarkFor={bookmarkFor} status={errorToast || bookmarkToast}
      onRemove={mark => changeBookmark(mark, false)} onQuiz={(topic, question) => {
        if (begin(topic, question.subtopic_id, false, [], 'focus', question.id)) { setStudyLibrary(undefined); setBookmarkNote(undefined); }
      }}/>}
    <input ref={file} type="file" aria-label="Select a study pack" accept=".zip,.study-pack,application/vnd.revisit.study-pack,application/zip,application/octet-stream" hidden onChange={importFile}/>
    <input ref={backupFile} type="file" aria-label="Select a backup" accept=".json,application/json" hidden onChange={restoreBackup}/>
    {practiceSetup && <PracticeSetup mode={practiceSetup.mode} topics={data.topics} projects={data.projects}
      initialScope={practiceSetup.scope} onClose={() => setPracticeSetup(undefined)} onStart={startPractice}/>}
    {summaryItem && (() => { const {pack, task, question, recall, block, answer} = summaryDetails(summaryItem);
      return <div className="scrim" onClick={() => setSummaryItem(undefined)}><section className="feedback-sheet" role="dialog" aria-modal="true" aria-label="Review answer" onClick={event => event.stopPropagation()}>
        <div className="section-head"><h2>Review answer</h2><button className="icon-button" aria-label="Close answer" onClick={() => setSummaryItem(undefined)}><X size={20}/></button></div>
        {task && <p className="prose">{task.prompt}</p>}
        {recall && <p className="notice">{recall.answer}</p>}
        {question && ('options' in question
          ? question.options.map(option => <p className={`notice ${option.id === answer && option.id !== question.correct_option_id ? 'revisit' : ''}`} key={option.id}>
            <strong>{option.id === question.correct_option_id ? 'Correct · ' : option.id === answer ? 'Your answer · ' : ''}{option.text}</strong><br/>{option.rationale}</p>)
          : <p className="notice">Expected answer {question.answer} {question.unit} · Your answer {answer || '—'}</p>)}
        {block && pack && <LessonBlock block={block} pack={pack} reveal/>}
      </section></div>; })()}
    {(newSubject || moving) && <div className="scrim" onClick={() => { setNewSubject(false); setMoving(false); }}><section className="feedback-sheet" role="dialog" aria-modal="true"
      aria-label={newSubject ? 'New subject' : 'Topic options'} onClick={event => event.stopPropagation()}>
      <div className="section-head"><h2>{newSubject ? 'New subject' : 'Topic options'}</h2><button className="icon-button" aria-label="Close options" onClick={() => { setNewSubject(false); setMoving(false); }}><X size={20}/></button></div>
      {newSubject && selectedProject ? <form onSubmit={event => {
        event.preventDefault(); const title = String(new FormData(event.currentTarget).get('name') ?? '').trim();
        if (title) void run(async () => {
          const subjects = [...(selectedProject.subjects ?? [])];
          if (!subjects.some(subject => subject.toLocaleLowerCase() === title.toLocaleLowerCase())) subjects.push(title);
          await saveProject({ ...selectedProject, subjects }); setNewSubject(false);
        });
      }}><label className="field">Subject name<input autoFocus required name="name" maxLength={100}/></label><button className="primary wide" disabled={working}>Create subject</button></form>
      : selectedTopic && <form onSubmit={event => {
        event.preventDefault(); const form = new FormData(event.currentTarget);
        const project = data.projects.find(item => item.id === form.get('project'));
        const destination = String(form.get('subject') ?? '').trim();
        if (project && destination) void run(async () => {
          await placePack(selectedTopic, project, destination, form.has('practice'));
          setProjectId(project.id); setMoving(false); setNote('Topic settings saved.');
        });
      }}><label className="field">Project<select name="project" defaultValue={selectedTopic.projectId}>{data.projects.map(project =>
        <option key={project.id} value={project.id}>{project.title}</option>)}</select></label>
        <label className="field">Subject<input name="subject" required maxLength={100} defaultValue={selectedTopic.subject}/></label>
        <label className="check-line"><input name="practice" type="checkbox" defaultChecked={selectedTopic.practice}/> Include in Shuffle and Test</label>
        <button className="primary wide" disabled={working}>Save topic settings</button></form>}
    </section></div>}
    {pendingCollection && <div className="scrim" onClick={() => setPendingCollection(undefined)}>
      <section className="feedback-sheet import-sheet" role="dialog" aria-modal="true" aria-label="Collection ZIP import" onClick={event => event.stopPropagation()}>
        <div className="section-head"><h2>Import collection</h2><button className="icon-button" aria-label="Close import" onClick={() => setPendingCollection(undefined)}><X size={20}/></button></div>
        <form className="import-form" onSubmit={confirmCollection}>
          <div className="import-title"><span className="sage-icon"><LibraryBig size={21}/></span><div><h3>{pendingCollection.title}</h3>
            <p className="muted">{plural(new Set(collectionPreview.map(entry => entry.subject)).size, 'subject')} · {plural(collectionPreview.length, 'pack')} · {plural(collectionPreview.reduce((sum, entry) => sum + entry.pack.manifest.subtopics.length, 0), 'subtopic')}</p></div></div>
          {collectionAdds && <label className="field">Add to project<input value={destination} onChange={event => setDestination(event.target.value)} maxLength={120} required/></label>}
          <fieldset className="surface collection-visibility">
            <legend>Collection visibility</legend>
            <label className="check-line"><input type="radio" name="collection-visibility" checked={!publishImport}
              onChange={() => setCollectionVisibility('private')}/><span><strong>Private</strong><small>Keep it in your library.</small></span></label>
            <label className="check-line"><input type="radio" name="collection-visibility" checked={publishImport} disabled={!cloud.account}
              onChange={() => setCollectionVisibility('shared')}/><span><strong>Public on this server</strong><small>{cloud.account
                ? 'Server members can find it in Shared collections after sync.' : 'Sign in to a server to use Shared collections.'}</small></span></label>
          </fieldset>
          <div className="collection-preview">
            {[...new Set(collectionPreview.map(entry => entry.subject))].map(group => <section key={group} className="surface collection-preview-group">
              <h3>{group}</h3>
              {collectionPreview.filter(entry => entry.subject === group).map(({ pack, status }) =>
                <p key={pack.manifest.pack_id}><span>{pack.manifest.title}</span><small>{status}</small></p>)}
            </section>)}
          </div>
          <div className="import-action"><button className="primary wide" disabled={working || (!collectionChanges.length && !publishImport) || (collectionAdds && !destination.trim())}>
            {publishImport ? collectionChanges.length ? 'Install and share' : 'Share installed packs'
              : collectionChanges.length ? `Install ${plural(collectionChanges.length, 'pack')}` : 'All packs already installed'}<ArrowRight size={18}/></button></div>
        </form>
      </section>
    </div>}
    {(pending || newProject) && <div className="scrim" onClick={() => { setPending(undefined); setNewProject(false); }}>
      <section className={`feedback-sheet ${pending ? 'import-sheet' : ''}`} role="dialog" aria-modal="true" aria-label={pending ? 'Study pack import' : 'New project'} onClick={event => event.stopPropagation()}>
        <div className="section-head"><h2>{pending ? 'Import pack' : 'New project'}</h2>
          <button className="icon-button" aria-label="Close" onClick={() => { setPending(undefined); setNewProject(false); }}><X size={21}/></button></div>
        {pending ? <form onSubmit={confirmImport} className="import-form">
          <div className="import-title"><span className="sage-icon"><FileText size={21}/></span><div><p className="kicker">Revision {pending.manifest.revision}{currentRevision && ' · Update'}</p>
            <h3>{pending.manifest.title}</h3><p className="muted">{pending.manifest.pack_id}{currentRevision ? ` · replaces revision ${currentRevision.revision}` : ` · ${plural(pending.manifest.subtopics.length, 'subtopic')}`}</p></div></div>
          {currentRevision && <section className="surface revision-card"><h3>Your progress</h3>
            <p><b className="accent-tint">{kept}</b><span>Keep their progress<small>Same item IDs and existing study history.</small></span></p>
            <p><b>{newIds.size-kept}</b><span>New items<small>Start as New.</small></span></p>
            <p><b>{oldIds.size-kept}</b><span>Removed<small>Their history stays on this device.</small></span></p></section>}
          <section className="pack-checks"><h3>Pack checks</h3>
            <p><Check size={16}/> Manifest is valid (format version {pending.manifest.format_version})</p>
            <p><Check size={16}/> Study items link to their explanations</p>
            {!!Object.keys(pending.assets).length && <p><Check size={16}/> {plural(Object.keys(pending.assets).length, 'bundled image')} found and referenced</p>}
          </section>
          <div className="placement"><span><small>Goes into</small><strong>{destination}{subject ? ` › ${subject}` : ''}</strong></span>
            <button type="button" className="outline" aria-expanded={editingPlacement} onClick={() => setEditingPlacement(!editingPlacement)}>{editingPlacement ? 'Done' : 'Change'}</button></div>
          {editingPlacement && <><label className="field">Project<input autoFocus required value={destination} onChange={event => setDestination(event.target.value)}/></label>
            <label className="field">Subject<input value={subject} onChange={event => setSubject(event.target.value)}/></label></>}
          <div className="import-action"><button className="primary wide" disabled={working || !destination.trim()}>{currentRevision ? 'Install revision' : 'Add to library'}<ArrowRight size={18}/></button></div>
        </form> : <form onSubmit={projectForm}><label className="field">Project name<input autoFocus required name="project" maxLength={120}/></label>
          <button className="primary wide" disabled={working}>Create project</button></form>}
      </section>
    </div>}
  </>;
}

createRoot(document.getElementById('root')!).render(<App/>);
if (import.meta.env.PROD && !Capacitor.isNativePlatform() && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js').catch(console.error); });
}
