import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { activeWorkspace, applyRecords, changeWorkspace, snapshot, type SyncRecord } from './db';
import { validatePack } from './packs.mjs';
import type { StudyPack } from './model';

export type Account = { server: string; token: string; id: string; email: string; name?: string };
export type AccountField = 'name' | 'email' | 'password';
type Profile = { id: string; email: string; name: string };
export type Registration = 'closed' | 'open' | 'invite';
export type SharedPack = { key: string; id: string; title: string; subject: string; revision: number; subtopics: string[] };
export type SharedCollection = {
  id: string; mine: boolean; title: string; author: string; description: string; project: string; packs: SharedPack[]; updated: string;
};
const ACCOUNT_KEY = 'revisit-server-account-v1';
const stampPattern = /^\d{16}-[a-f0-9]{16}$/;

export function serverAddress(input: string) {
  let url: URL;
  try { url = new URL(input.trim()); } catch { throw new Error('Enter the full server address, including https://.'); }
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('Enter the server origin without a path, credentials, or query.');
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new Error('Use HTTPS to connect to a server.');
  }
  return url.origin;
}

export function cachedAccount(): Account | null {
  try {
    const account = JSON.parse(localStorage.getItem(ACCOUNT_KEY) ?? 'null') as Account | null;
    if (!account || !account.token || !account.id || !account.email) return null;
    return { ...account, server: serverAddress(account.server) };
  } catch { return null; }
}

export function useAccount(account: Account | null) {
  if (account) localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account));
  else localStorage.removeItem(ACCOUNT_KEY);
  changeWorkspace(account ? `${account.server}/${account.id}` : undefined);
}

class CloudError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function request<T>(server: string, path: string, method = 'GET', data?: unknown, token?: string): Promise<T> {
  const url = server + path;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = token;
  let status: number;
  let value: unknown;
  if (Capacitor.isNativePlatform()) {
    const response = await CapacitorHttp.request({ url, method, headers, data, connectTimeout: 8000, readTimeout: 30000, disableRedirects: true });
    status = response.status;
    value = response.data;
  } else {
    const response = await fetch(url, { method, headers, body: data === undefined ? undefined : JSON.stringify(data),
      signal: AbortSignal.timeout(30000), redirect: 'error', cache: 'no-store' });
    status = response.status;
    value = await response.json().catch(() => null);
  }
  if (status < 200 || status >= 300) {
    const detail = value && typeof value === 'object' && 'message' in value ? String(value.message) : 'Request failed.';
    throw new CloudError(status, status === 401 ? 'Your server session expired. Sign in again to sync.' : detail);
  }
  if (!value || typeof value !== 'object') throw new Error('The server did not return a Revisit response.');
  return value as T;
}

export async function checkServer(input: string) {
  const address = serverAddress(input);
  const data = await request<{ application?: string; version?: number; registration: Registration }>(address, '/api/revisit/config');
  if (data.application !== 'revisit' || data.version !== 1) throw new Error('This is not a compatible Revisit server.');
  return { address, registration: data.registration };
}

export async function authenticate(server: string, email: string, password: string, create = false, invite = ''): Promise<Account> {
  if (create) await request(server, '/api/revisit/register', 'POST', { email, password, invite });
  const account = await request<{ token: string; record: Profile }>(
    server, '/api/collections/users/auth-with-password', 'POST', { identity: email, password });
  if (!account.token || !account.record?.id) throw new Error('The server did not return a valid account.');
  return { server, token: account.token, id: account.record.id, email: account.record.email || email, name: account.record.name };
}

export async function accountProfile(account: Account): Promise<Account> {
  const { profile } = await request<{ profile: Profile }>(account.server, '/api/revisit/account', 'GET', undefined, account.token);
  return { ...account, ...profile };
}

export async function updateAccount(account: Account, field: AccountField, value: string, currentPassword: string): Promise<Account> {
  const result = await request<{ profile: Profile; token: string }>(
    account.server, '/api/revisit/account', 'PATCH', { field, value, currentPassword }, account.token);
  if (result.profile.id !== account.id || !result.token) throw new Error('The server returned an invalid account.');
  return { ...account, ...result.profile, token: result.token };
}

export const permanentPublicationError = (error: unknown) =>
  error instanceof CloudError && [400, 403, 404].includes(error.status) ? error.message : undefined;
const INDEX = '/api/revisit/index';
const RECORD = '/api/revisit/record';
const COLLECTIONS = '/api/revisit/collections';
const keyPath = (key: string) => `?key=${encodeURIComponent(key)}`;
const isImmutable = (key: string) => key.startsWith('packs/') || key.startsWith('events/');

export function verifyRecord(record: SyncRecord) {
  if (!stampPattern.test(record.stamp) || typeof record.payload !== 'string' || typeof record.key !== 'string') {
    throw new Error('Invalid server record.');
  }
  if (record.key.startsWith('packs/')) validatePack(JSON.parse(record.payload).pack);
  return record;
}

export async function syncAccount(account: Account) {
  const space = activeWorkspace();
  if (space !== `revisit-account:${account.server}/${account.id}`) throw new Error('Switch to your server library before syncing.');
  const local = new Map((await snapshot(space)).map(record => [record.key, record]));
  const remote = new Map<string, string>();
  let after = '';
  do {
    const page = await request<{ items: { entity: string; stamp: string }[]; next: string | null }>(
      account.server, INDEX + `?after=${encodeURIComponent(after)}`, 'GET', undefined, account.token);
    for (const item of page.items) remote.set(item.entity, item.stamp);
    after = page.next ?? '';
  } while (after);

  const fetchRecord = async (key: string) => verifyRecord(await request<SyncRecord>(
    account.server, RECORD + keyPath(key), 'GET', undefined, account.token));
  const incoming: SyncRecord[] = [];
  const conform: { local: SyncRecord; remote: SyncRecord }[] = [];
  for (const [key, remoteStamp] of remote) {
    const device = local.get(key);
    if (!device || device.stamp < remoteStamp || isImmutable(key) && device.stamp !== remoteStamp) {
      const server = await fetchRecord(key);
      if (device && isImmutable(key)) {
        if (!samePayload(device.payload, server.payload)) {
          throw new Error(`A different copy of ${key.split('/').slice(1).join('/')} already exists on this account.`);
        }
        conform.push({ local: device, remote: server });
      } else incoming.push(server);
    }
  }
  for (const [key, device] of local) {
    const remoteStamp = remote.get(key);
    if (remoteStamp && (isImmutable(key) || remoteStamp >= device.stamp)) continue;
    const saved = await request<{ stamp: string }>(account.server, RECORD, 'PUT', device, account.token);
    if (saved.stamp !== device.stamp) {
      const server = await fetchRecord(key);
      if (isImmutable(key)) conform.push({ local: device, remote: server });
      else incoming.push(server);
    }
  }
  await applyRecords(incoming, space);
  const { acknowledge } = await import('./db');
  await acknowledge(conform, space);
  return Date.now();
}

function samePayload(left: string, right: string) {
  const sorted = (value: string) => JSON.stringify(JSON.parse(value), (_, node: unknown) =>
    node && typeof node === 'object' && !Array.isArray(node)
      ? Object.fromEntries(Object.entries(node).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)) : node);
  return left === right || sorted(left) === sorted(right);
}

export async function collections(account: Account) {
  return (await request<{ items: SharedCollection[] }>(account.server, COLLECTIONS, 'GET', undefined, account.token)).items;
}
export async function sharedPack(account: Account, collection: SharedCollection, entry: SharedPack) {
  const { pack } = await request<{ pack: StudyPack }>(account.server, `${COLLECTIONS}/${encodeURIComponent(collection.id)}/pack${keyPath(entry.key)}`, 'GET', undefined, account.token);
  validatePack(pack);
  if (pack.manifest.pack_id !== entry.id || pack.manifest.revision !== entry.revision) throw new Error('The collection changed. Refresh it and try again.');
  return pack;
}
export const publishCollection = (account: Account, draft: { id?: string; requestId?: string; title: string; description: string; author: string; project: string; packs: string[] }) =>
  request<{id: string}>(account.server, COLLECTIONS, 'POST', draft, account.token);
export const unpublishCollection = (account: Account, id: string) =>
  request<{removed: boolean}>(account.server, `${COLLECTIONS}/${encodeURIComponent(id)}`, 'DELETE', undefined, account.token);
