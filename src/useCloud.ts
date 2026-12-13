import { useCallback, useEffect, useRef, useState } from 'react';
import { activeWorkspace, applyRecords, listenChanges, pendingPublications, removePublication, savePublication, snapshot } from './db';
import { cachedAccount, permanentPublicationError, publishCollection, syncAccount, useAccount, type Account } from './cloud';

const restored = cachedAccount();
useAccount(restored);

export function useCloud(onChange: () => void) {
  const [account, setAccount] = useState(restored);
  const [status, setStatus] = useState(restored ? 'Checking for changes…' : '');
  const [syncing, setSyncing] = useState(false);
  const current = useRef(account);
  const executing = useRef<Promise<number> | null>(null);
  const changed = useRef(onChange);
  changed.current = onChange;

  async function sync(candidate = current.current) {
    if (!candidate) throw new Error('Connect to a server first.');
    if (executing.current) return executing.current;
    const space = activeWorkspace();
    const promise = (async () => {
      const jobs = await pendingPublications(space);
      const time = await syncAccount(candidate);
      for (const { id, error, ...draft } of jobs) {
        if (current.current !== candidate) break;
        if (error) continue;
        try {
          await publishCollection(candidate, { ...draft, requestId: id });
          await removePublication(id, space);
        } catch (failure) {
          const issue = permanentPublicationError(failure);
          if (!issue) break;
          await savePublication({ id, ...draft, error: issue }, space);
        }
      }
      return time;
    })();
    executing.current = promise;
    setSyncing(true);
    try {
      const time = await promise;
      if (current.current === candidate) {
        setStatus(`Last synced ${new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(time)}`);
        changed.current();
      }
      return time;
    } catch (error) {
      if (current.current === candidate) setStatus(error instanceof Error ? error.message : 'Sync unavailable. Your changes are saved here.');
      throw error;
    } finally {
      if (executing.current === promise) { executing.current = null; setSyncing(false); }
    }
  }
  useEffect(() => {
    if (!account) return;
    let debounce: ReturnType<typeof setTimeout>;
    const quietly = () => { void sync(account).catch(() => {}); };
    const changed = () => { clearTimeout(debounce); debounce = setTimeout(quietly, 1200); };
    const stop = listenChanges(changed);
    const timer = setInterval(quietly, 25_000);
    window.addEventListener('online', quietly);
    if (!executing.current) quietly();
    return () => { clearTimeout(debounce); clearInterval(timer); stop(); window.removeEventListener('online', quietly); };
  }, [account]);

  async function connect(next: Account, copyLocal: boolean) {
    if (executing.current) await executing.current.catch(() => {});
    const guest = copyLocal ? (await snapshot('revisit-study')).filter(item => item.key !== 'sessions/active') : [];
    useAccount(next);
    current.current = next;
    setStatus('Checking for changes…');
    try {
      await sync(next);
      if (guest.length) {
        await applyRecords(guest, undefined, true);
        changed.current();
        await sync(next);
      }
    } finally {
      setAccount(next);
      changed.current();
    }
  }

  function disconnect() {
    useAccount(null); current.current = null; setAccount(null); setStatus(''); changed.current();
  }
  const replaceIdentity = useCallback((previous: Account, next: Account) => {
    const active = current.current;
    if (active?.token !== previous.token || active.id !== previous.id || active.server !== previous.server ||
        next.id !== previous.id || next.server !== previous.server) return;
    useAccount(next); current.current = next; setAccount(next);
  }, []);
  return { account, status, syncing, sync, connect, disconnect, replaceIdentity };
}
