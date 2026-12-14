import { useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, ChevronRight, Cloud, Smartphone } from 'lucide-react';
import { authenticate, checkServer, type Account, type Registration } from './cloud';

type Connect = (account: Account, copy: boolean) => Promise<void>;

export function ServerConnection({ account, address, onConnect, onCancel }: {
  account: Account | null; address?: string; onConnect: Connect; onCancel: () => void;
}) {
  const [server, setServer] = useState(account?.server ?? address ?? '');
  const [capabilities, setCapabilities] = useState<{ address: string; registration: Registration }>();
  const [email, setEmail] = useState(account?.email ?? '');
  const [password, setPassword] = useState('');
  const [invite, setInvite] = useState('');
  const [register, setRegister] = useState(false);
  const [copy, setCopy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(''); setBusy(true);
    try {
      if (!capabilities) setCapabilities(await checkServer(server));
      else {
        const identity = await authenticate(capabilities.address, email.trim(), password, register, invite);
        await onConnect(identity, copy);
        setPassword('');
      }
    } catch (error) { setError(error instanceof Error ? error.message : 'Could not connect to the server.'); }
    finally { setBusy(false); }
  }
  return <form onSubmit={event => void submit(event)} className="server-form">
      {capabilities && <h2>{register ? 'Create an account' : 'Sign in to your server'}</h2>}
      <label className="field">Server address<input type="url" placeholder="https://study.example.com" value={server} required
        onChange={event => { setServer(event.target.value); setCapabilities(undefined); setRegister(false); }} disabled={busy}/></label>
      {!!capabilities && <>
        <label className="field">Email<input type="email" autoComplete="username" autoFocus required value={email} onChange={event => setEmail(event.target.value)}/></label>
        <label className="field">Password<input type="password" autoComplete={register ? 'new-password' : 'current-password'} required value={password}
          minLength={register ? 12 : undefined} onChange={event => setPassword(event.target.value)}/></label>
        {register && capabilities.registration === 'invite' && <label className="field">Invite code<input required value={invite} onChange={event => setInvite(event.target.value)}/></label>}
        {capabilities.registration === 'closed' && <p className="muted">Accounts are created by your server admin.</p>}
        {!account && <label className="check-line"><input type="checkbox" checked={copy} onChange={event => setCopy(event.target.checked)}/> Copy this device’s existing library and study history to the account</label>}
      </>}
      {error && <p role="alert" className="notice revisit">{error}</p>}
      <button className="primary wide" disabled={busy}>{busy ? 'Connecting…' : capabilities ? register ? 'Create account' : 'Sign in' : 'Continue'}<ArrowRight size={17}/></button>
      {capabilities && capabilities.registration !== 'closed' && <button type="button" className="plain" disabled={busy} onClick={() => setRegister(!register)}>
        {register ? 'Use an existing account' : 'Create an account'}</button>}
      <button type="button" className="plain" disabled={busy} onClick={onCancel}><ArrowLeft size={16}/>Back</button>
    </form>;
}

export function ServerSettings({ account, status, syncing, startOpen, onConnect, onDisconnect, onSync }: {
  account: Account | null; status: string; syncing: boolean; startOpen: boolean; onConnect: Connect;
  onDisconnect: (keepCopy: boolean) => Promise<void>; onSync: () => void;
}) {
  const [expanded, setExpanded] = useState(startOpen);
  const [connecting, setConnecting] = useState(startOpen && !account);
  const [disconnecting, setDisconnecting] = useState(false);
  const [keepCopy, setKeepCopy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const expired = status.includes('session expired');
  const syncSummary = account ? expired ? 'Sign in again to sync' : syncing ? 'Syncing…'
    : !status || status.startsWith('Checking') || status.startsWith('Last synced') ? 'Server sync enabled' : 'Sync paused · Study offline'
    : 'On this device';
  return <section className="sync-setting">
    <button className="row settings-row" aria-expanded={expanded} onClick={() => {
      setExpanded(!expanded); setConnecting(false); setDisconnecting(false); setError('');
    }}>
      <span className="sage-icon">{account ? <Cloud size={19}/> : <Smartphone size={19}/>}</span>
      <span><strong>Storage and sync</strong><small>{syncSummary}</small></span><ChevronRight size={18}/>
    </button>
    {expanded && <div className="sync-details">
      {connecting ? <ServerConnection account={account} address={location.protocol === 'https:' ? location.origin : undefined}
        onConnect={async (next, copy) => { await onConnect(next, copy); setExpanded(false); setConnecting(false); }}
        onCancel={() => setConnecting(false)}/> : account ? <>
      <p className="sync-identity"><strong>{account.email}</strong><small>{account.server}</small></p>
      <p className="muted server-status" role="status">{syncing ? 'Syncing…' : status}</p>
      <div className="server-actions">
      <button className="outline" disabled={syncing} onClick={onSync}>Sync now</button>
      <button className="outline" onClick={() => { setConnecting(true); setDisconnecting(false); }}>{expired ? 'Sign in again' : 'Change connection'}</button>
      <button className="plain" onClick={() => setDisconnecting(!disconnecting)}>Use this device only</button>
      {disconnecting && <div className="disconnect-block">
        <label className="check-line"><input type="checkbox" checked={keepCopy} onChange={event => setKeepCopy(event.target.checked)}/> Keep a copy of this account’s library on this device</label>
        <button className="outline" disabled={busy} onClick={() => {
          setBusy(true); setError('');
          void onDisconnect(keepCopy).then(() => setExpanded(false))
            .catch(error => setError(error instanceof Error ? error.message : 'Could not switch modes.')).finally(() => setBusy(false));
        }}>Switch to device only</button>
        {error && <p role="alert" className="notice revisit">{error}</p>}
      </div>}
      </div></> : <button className="outline" onClick={() => setConnecting(true)}>Connect a server</button>}
    </div>}
  </section>;
}
