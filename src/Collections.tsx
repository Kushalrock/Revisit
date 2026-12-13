import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, BookOpen, ChevronRight, Cloud, Download, Plus } from 'lucide-react';
import { collections, publishCollection, sharedPack, unpublishCollection, type Account, type SharedCollection } from './cloud';
import { installPacks, type PendingPublication } from './db';
import type { CollectionEntry, Project, Topic } from './model';

type Props = { account: Account | null; projects: Project[]; topics: Topic[]; onConnect: () => void;
  onSync: () => Promise<number>; onInstalled: (project: Project) => void; onImport: () => void;
  onExport: (title: string, project: string, entries: CollectionEntry[]) => Promise<void>;
  publications: PendingPublication[]; publishing: boolean;
  onCancelPublication: (id: string) => void; onRetryPublication: (item: PendingPublication) => void };
type Draft = { id?: string; title: string; author: string; description: string; project: string; packs: string[] };
const empty = (): Draft => ({ title: '', author: '', description: '', project: '', packs: [] });
const topicKey = (topic: Topic) => `packs/${topic.id}/${topic.revision}`;

export function Collections({ account, topics, projects, onConnect, onSync, onInstalled, onImport, onExport,
  publications, publishing, onCancelPublication, onRetryPublication }: Props) {
  const [items, setItems] = useState<SharedCollection[]>([]);
  const [selected, setSelected] = useState<SharedCollection>();
  const [draft, setDraft] = useState<Draft>();
  const [destination, setDestination] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(!!account);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pendingCount = publications.length;
  useEffect(() => {
    if (!account) return;
    let current = true;
    collections(account).then(value => { if (current) { setItems(value); setError(''); } })
      .catch(error => { if (current) setError(error instanceof Error ? error.message : 'Collections unavailable offline.'); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [account, pendingCount]);

  if (!account) return <section className="collection-view"><button className="outline wide" onClick={onImport}><Plus size={17}/>Import collection ZIP</button>
    <div className="surface empty-state"><Cloud size={23}/><h2>Shared collections</h2>
      <p>Connect to a server to browse and share study packs.</p><button className="outline" onClick={onConnect}>Connect a server</button></div></section>;
  const identity = account;
  const mineCanPublish = topics.length > 0;
  async function action(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError('');
    try { await task(); }
    catch (error) { setError(error instanceof Error ? error.message : 'Could not complete this action.'); }
    finally { setBusy(false); }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    await action(async () => { await onSync(); await publishCollection(identity, draft); setItems(await collections(identity)); setDraft(undefined); setSelected(undefined); });
  }
  async function loadEntries(item: SharedCollection, keys?: string[]) {
    const entries: CollectionEntry[] = [];
    for (const entry of item.packs) {
      if (keys && !keys.includes(entry.key)) continue;
      const cached = topics.find(topic => topic.id === entry.id && topic.revision === entry.revision);
      entries.push({ pack: cached ?? await sharedPack(identity, item, entry), subject: entry.subject });
    }
    return entries;
  }
  async function add(event: FormEvent) {
    event.preventDefault();
    if (!selected || !destination.trim()) return;
    await action(async () => {
      const project = projects.find(item => item.title.toLocaleLowerCase() === destination.trim().toLocaleLowerCase())
        ?? { id: crypto.randomUUID(), title: destination.trim() };
      const packs = await loadEntries(selected, chosen);
      await installPacks(packs, project, true);
      const existingPlacement = packs.map(({ pack }) => topics.find(topic => topic.id === pack.manifest.pack_id));
      const updated = existingPlacement.every(Boolean) ? projects.find(item => item.id === existingPlacement[0]?.projectId) : undefined;
      setSelected(undefined); onInstalled(updated ?? project);
    });
  }
  function open(item: SharedCollection) {
    setSelected(item); setError('');
    setDestination(item.project || item.title);
    setChosen(item.packs.filter(pack => !topics.some(topic => topic.id === pack.id)).map(pack => pack.key));
  }
  const filtered = items.filter(item => `${item.title} ${item.author} ${item.description} ${item.packs.map(pack => pack.subject).join(' ')}`.toLowerCase().includes(search.trim().toLowerCase()));
  return <section className="collection-view">
    {error && <p className="notice revisit" role="alert">{error}</p>}
    {draft ? <form onSubmit={event => void save(event)} className="surface collection-form">
      <button className="plain" type="button" onClick={() => setDraft(undefined)}><ArrowLeft size={17}/> Back</button>
      <h2>{draft.id ? 'Update collection' : 'Share a collection'}</h2>
      <p className="muted">Members on your server can add a copy of the selected packs.</p>
      <label className="field">Collection title<input required maxLength={100} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })}/></label>
      <label className="field">Display name<input maxLength={60} value={draft.author} onChange={event => setDraft({ ...draft, author: event.target.value })}/></label>
      <label className="field">Description<textarea maxLength={500} rows={2} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })}/></label>
      <label className="field">Select a project’s packs<select value={draft.project} onChange={event => {
        const project = projects.find(item => item.title === event.target.value);
        setDraft({ ...draft, title: draft.title || project?.title || '', project: project?.title ?? '',
          packs: project ? topics.filter(topic => topic.projectId === project.id).map(topicKey) : [] });
      }}><option value="">Choose packs below</option>{projects.map(project => <option key={project.id}>{project.title}</option>)}</select></label>
      {topics.map(topic => <label className="check-line collection-pack" key={topic.id}><input type="checkbox" checked={draft.packs.includes(topicKey(topic))}
        onChange={event => { const key = topicKey(topic); setDraft({ ...draft, packs: event.target.checked ? [...draft.packs, key] : draft.packs.filter(value => value !== key) }); }}/>
        <span>{topic.manifest.title}<small>{topic.subject} · Revision {topic.revision}</small></span></label>)}
      <button className="primary wide" disabled={busy || !draft.packs.length}>{busy ? 'Publishing…' : 'Publish collection'}</button>
    </form> : selected ? <form onSubmit={event => void add(event)} className="surface collection-form">
      <button className="plain" type="button" onClick={() => setSelected(undefined)}><ArrowLeft size={17}/> Collections</button>
      <span className="kicker">Shared by {selected.author}</span><h2>{selected.title}</h2>
      {selected.description && <p className="muted">{selected.description}</p>}
      <label className="field">Add to project<input required value={destination} onChange={event => setDestination(event.target.value)}/></label>
      {selected.packs.map(pack => {
        const existing = topics.find(topic => topic.id === pack.id);
        const sameOrOlder = !!existing && existing.revision >= pack.revision;
        return <details className="collection-pack" key={pack.key}><summary>{pack.title} <small>{pack.subject} · Revision {pack.revision}</small></summary>
          <ul>{pack.subtopics.map((title, index) => <li key={index}>{title}</li>)}</ul>
          <label className="check-line"><input type="checkbox" disabled={sameOrOlder} checked={chosen.includes(pack.key)} onChange={event =>
            setChosen(event.target.checked ? [...chosen, pack.key] : chosen.filter(key => key !== pack.key))}/>
            {sameOrOlder ? 'Already in your library' : existing ? 'Apply this newer revision' : 'Add this pack'}</label>
        </details>;
      })}
      <button className="primary wide" disabled={busy || !chosen.length}>{busy ? 'Adding packs…' : 'Add selected packs'}</button>
      <button className="outline wide" type="button" disabled={busy} onClick={() => void action(async () =>
        onExport(selected.title, selected.project || selected.title, await loadEntries(selected)))}>
        <Download size={16}/>Download collection ZIP</button>
      {selected.mine && <div className="server-actions">
        <button className="outline" type="button" onClick={() => setDraft({ id: selected.id, title: selected.title, description: selected.description,
          author: selected.author, project: selected.project, packs: selected.packs.flatMap(pack => topics.find(topic => topic.id === pack.id) ? [topicKey(topics.find(topic => topic.id === pack.id)!)] : []) })}>Edit collection</button>
        <button className="plain" type="button" disabled={busy} onClick={() => {
          if (!window.confirm('Unpublish this collection? Imported copies will stay in their owners’ libraries.')) return;
          void action(async () => { await unpublishCollection(identity, selected.id); setItems(await collections(identity)); setSelected(undefined); });
        }}>Unpublish</button>
      </div>}
    </form> : <>
      <button className="outline wide" onClick={onImport}><Plus size={17}/>Import collection ZIP</button>
      {publications.map(item => <div className="surface collection-form" key={item.id}>
        <strong>{item.title}</strong><p className="muted">{item.error || 'Waiting to publish on this server.'}</p>
        {item.error && <button className="outline" disabled={publishing} onClick={() => onRetryPublication(item)}>Retry publishing</button>}
        <button className="plain" disabled={publishing} onClick={() => onCancelPublication(item.id)}>Cancel publishing</button>
      </div>)}
      <div className="collection-tools"><input type="search" aria-label="Search collections" placeholder="Search collections" value={search} onChange={event => setSearch(event.target.value)}/>
        <button className="outline" disabled={busy} onClick={() => void action(async () => setItems(await collections(identity)))}>Refresh</button></div>
      {loading ? <p className="muted">Loading collections…</p> : !filtered.length &&
        <div className="surface empty-state"><BookOpen size={20}/><h2>{search ? 'No matching collections' : 'No shared collections yet'}</h2>
          <p>{search ? 'Try a subject, title, or author.' : 'Publish a collection to share packs on your server.'}</p></div>}
      {filtered.map(item => <button className="project-card collection-row" key={item.id} onClick={() => open(item)}>
        <span><strong>{item.title}</strong><small>{item.author} · {item.packs.length} {item.packs.length === 1 ? 'pack' : 'packs'}</small></span><ChevronRight size={18}/>
      </button>)}
      {mineCanPublish && <button className="outline wide" onClick={() => setDraft({ ...empty(), author: account.name ?? '' })}><Plus size={17}/>Share a collection</button>}
    </>}
  </section>;
}
