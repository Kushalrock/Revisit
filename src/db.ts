import type { Bookmark, CollectionEntry, Placement, Project, Result, Session, StudyPack, Topic } from './model';
import type { Override } from './design';

type StoredPack = { id: string; pack: StudyPack };
type Settings = { id: 'preferences'; theme: 'system' | 'light' | 'dark'; textSize: number; mastery?: Record<string, Override>; setupComplete?: boolean; haptics?: boolean; reminderPromptSeen?: boolean };
export type EntityStore = 'packs' | 'projects' | 'placements' | 'events' | 'sessions';
export type SyncRecord = { key: string; stamp: string; payload: string };
export type PendingPublication = {
  id: string; title: string; author: string; description: string; project: string; packs: string[]; error?: string;
};
type Entity = { id: string };
type Version = { id: string; stamp: string };
export const preferences: Settings = { id: 'preferences', theme: 'system', textSize: 17 };
export const entityStores: EntityStore[] = ['packs', 'projects', 'placements', 'events', 'sessions'];
const names = [...entityStores, 'settings', 'versions', 'publications', 'bookmarks'];
const opened = new Map<string, Promise<IDBDatabase>>();
const nonce = [...crypto.getRandomValues(new Uint8Array(8))].map(byte => byte.toString(16).padStart(2, '0')).join('');
const UPDATE = 'revisit-local-change';
let lastStamp = 0;
let workspace = 'revisit-study';

export function changeWorkspace(name?: string) { workspace = name ? `revisit-account:${name}` : 'revisit-study'; }
export function activeWorkspace() { return workspace; }
export function listenChanges(action: () => void) {
  window.addEventListener(UPDATE, action); return () => window.removeEventListener(UPDATE, action);
}
function database(name = workspace) {
  const existing = opened.get(name);
  if (existing) return existing;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, 4);
    request.onupgradeneeded = () => {
      for (const store of names) {
        if (!request.result.objectStoreNames.contains(store)) request.result.createObjectStore(store, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); opened.delete(name); };
      resolve(request.result);
    };
    request.onerror = () => { opened.delete(name); reject(request.error); };
  });
  opened.set(name, opening);
  return opening;
}

function stamp() {
  lastStamp = Math.max(Date.now(), lastStamp + 1);
  return `${String(lastStamp).padStart(16, '0')}-${nonce}`;
}

function write<T extends Entity>(tx: IDBTransaction, store: EntityStore, item: T | null, id = item?.id ?? 'active', version = stamp()) {
  const table = tx.objectStore(store);
  if (item) table.put(item);
  else table.delete(id);
  tx.objectStore('versions').put({ id: `${store}/${id}`, stamp: version } satisfies Version);
}

async function getAll<T>(name: string, space = workspace): Promise<T[]> {
  const target = await database(space);
  return new Promise((resolve, reject) => {
    const request = target.transaction(name).objectStore(name).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function update(names: string[], action: (tx: IDBTransaction) => void, space = workspace, notify = true) {
  const target = await database(space);
  return new Promise<void>((resolve, reject) => {
    const tx = target.transaction(names, 'readwrite');
    tx.oncomplete = () => {
      if (notify && names.includes('versions')) window.dispatchEvent(new Event(UPDATE));
      resolve();
    };
    tx.onabort = () => reject(tx.error ?? new Error('The storage update was cancelled.'));
    action(tx);
  });
}

export async function library() {
  const space = workspace;
  const [packs, placements, projects, events, sessions, settings, publications, bookmarks] = await Promise.all([
    getAll<StoredPack>('packs', space), getAll<Placement>('placements', space), getAll<Project>('projects', space),
    getAll<Result>('events', space), getAll<{ id: 'active'; session: Session }>('sessions', space), getAll<Settings>('settings', space),
    pendingPublications(space), getAll<Bookmark>('bookmarks', space),
  ]);
  const revisions = new Map(packs.map(row => [row.id, row.pack]));
  const topics = placements.flatMap(placement => {
    const pack = revisions.get(`${placement.id}/${placement.revision}`);
    return pack ? [{ ...placement, ...pack }] : [];
  });
  return { topics, revisions, projects, events, publications, bookmarks, session: sessions.at(0)?.session ?? null, settings: settings.at(0) ?? preferences };
}

export const storeBookmark = (bookmark: Bookmark, save: boolean, space = workspace) =>
  update(['bookmarks'], tx => {
    const table = tx.objectStore('bookmarks');
    if (save) table.put(bookmark);
    else table.delete(bookmark.id);
  }, space);

export const pendingPublications = (space = workspace) => getAll<PendingPublication>('publications', space);
export const removePublication = (id: string, space = workspace) =>
  update(['publications'], tx => tx.objectStore('publications').delete(id), space);
export const savePublication = (item: PendingPublication, space = workspace) =>
  update(['publications'], tx => tx.objectStore('publications').put(item), space);

export const saveProject = (project: Project) => update(['projects', 'versions'], tx => write(tx, 'projects', project));
export const saveSettings = (settings: Settings) => update(['settings'], tx => tx.objectStore('settings').put(settings));
export const completeSetup = (space = workspace) => update(['settings'], tx => {
  const table = tx.objectStore('settings');
  const request = table.get(preferences.id);
  request.onsuccess = () => table.put({ ...(request.result ?? preferences), setupComplete: true });
}, space);

export function installPacks(entries: CollectionEntry[], project: Project, keepPlacements = false, publication?: PendingPublication) {
  return update(['projects', 'packs', 'placements', 'versions', 'publications'], tx => {
    if (publication) tx.objectStore('publications').put(publication);
    let savedProject = false;
    const importedAt = Date.now();
    for (const [index, { pack, subject }] of entries.entries()) {
      const { pack_id: id, revision } = pack.manifest;
      const previous = tx.objectStore('placements').get(id);
      previous.onsuccess = () => {
        if (previous.result?.revision >= revision) return;
        const placement = keepPlacements ? previous.result as Placement | undefined : undefined;
        if (!placement && !savedProject) {
          write(tx, 'projects', project);
          savedProject = true;
        }
        write(tx, 'packs', { id: `${id}/${revision}`, pack } satisfies StoredPack);
        write(tx, 'placements', { id, revision, projectId: placement?.projectId ?? project.id, subject: placement?.subject ?? subject,
          addedAt: previous.result?.addedAt ?? importedAt + index, practice: previous.result?.practice ?? true } satisfies Placement);
      };
    }
  });
}
export const install = (pack: StudyPack, project: Project, subject: string) => installPacks([{ pack, subject }], project);
export function placePack(placement: Placement, project: Project, subject: string, practice: boolean) {
  return update(['projects', 'placements', 'versions'], tx => {
    write(tx, 'projects', project);
    const { id, revision, addedAt } = placement;
    write(tx, 'placements', { id, revision, addedAt, projectId: project.id, subject, practice } satisfies Placement);
  });
}

export function saveSession(session: Session | null, result?: Result) {
  return update(result ? ['sessions', 'events', 'versions'] : ['sessions', 'versions'], tx => {
    write(tx, 'sessions', session ? { id: 'active', session } as Entity : null);
    if (result) write(tx, 'events', result);
  });
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_, item: unknown) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item);
}

export async function snapshot(space = workspace): Promise<SyncRecord[]> {
  const target = await database(space);
  return new Promise((resolve, reject) => {
    const tx = target.transaction([...entityStores, 'versions'], 'readwrite');
    const versionStore = tx.objectStore('versions');
    const pending = [versionStore.getAll(), ...entityStores.map(store => tx.objectStore(store).getAll())];
    let left = pending.length;
    const result: SyncRecord[] = [];
    for (const request of pending) request.onsuccess = () => {
      if (--left) return;
      const versions = new Map((pending[0].result as Version[]).map(row => [row.id, row.stamp]));
      for (const version of versions.values()) lastStamp = Math.max(lastStamp, Number(version.slice(0, 16)));
      entityStores.forEach((store, index) => {
        for (const value of pending[index + 1].result as Entity[]) {
          const key = `${store}/${value.id}`;
          const version = versions.get(key) ?? stamp();
          if (!versions.has(key)) versionStore.put({ id: key, stamp: version });
          result.push({ key, stamp: version, payload: canonical(value) });
        }
      });
      const sessionVersion = versions.get('sessions/active');
      if (sessionVersion && !result.some(item => item.key === 'sessions/active')) {
        result.push({ key: 'sessions/active', stamp: sessionVersion, payload: 'null' });
      }
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error ?? new Error('Cannot read your library.'));
  });
}

export async function applyRecords(records: SyncRecord[], space = workspace, onlyMissing = false) {
  if (!records.length) return;
  const decoded = records.map(record => {
    const slash = record.key.indexOf('/');
    const store = record.key.slice(0, slash) as EntityStore;
    const id = record.key.slice(slash + 1);
    const item = JSON.parse(record.payload) as Entity | null;
    if (!entityStores.includes(store) || !id || (item ? item.id !== id : record.key !== 'sessions/active')) {
      throw new Error('The server returned an invalid library record.');
    }
    lastStamp = Math.max(lastStamp, Number(record.stamp.slice(0, 16)));
    return { ...record, store, id, item };
  });
  await update([...entityStores, 'versions'], tx => {
    for (const record of decoded) {
      const request = tx.objectStore('versions').get(record.key);
      request.onsuccess = () => {
        const existing = request.result as Version | undefined;
        if (existing && (onlyMissing || existing.stamp >= record.stamp)) return;
        write(tx, record.store, record.item, record.id, record.stamp);
      };
    }
  }, space, false);
}

export function acknowledge(pairs: { local: SyncRecord; remote: SyncRecord }[], space = workspace) {
  if (!pairs.length) return Promise.resolve();
  return update(['versions'], tx => {
    const store = tx.objectStore('versions');
    for (const { local, remote } of pairs) {
      const request = store.get(local.key);
      request.onsuccess = () => {
        if (request.result?.stamp === local.stamp) store.put({ id: local.key, stamp: remote.stamp });
      };
    }
  }, space, false);
}

export function pinnedTopic(topics: Topic[], revisions: Map<string, StudyPack>, session: Session) {
  const topic = topics.find(item => item.id === session.packId);
  const pack = revisions.get(`${session.packId}/${session.revision}`);
  return topic && pack ? { ...topic, ...pack } : undefined;
}
