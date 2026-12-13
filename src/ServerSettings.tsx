import { useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Cloud, Smartphone } from 'lucide-react';
import { authenticate, checkServer, type Account, type Registration } from './cloud';

type Props = { account: Account | null; status: string; syncing: boolean;
  startExpanded?: boolean; onConnect: (account: Account, copy: boolean) => Promise<void>;
  onDisconnect: (keepCopy: boolean) => Promise<void>; onSync: () => void; };

export function ServerSettings({ account, status, syncing, startExpanded = false, onConnect, onDisconnect, onSync }: Props) {
  const [expanded, setExpanded] = useState(startExpanded);
  const [disconnecting, setDisconnecting] = useState(false);
  const [keepCopy, setKeepCopy] = useState(false);
  const [server, setServer] = useState(account?.server ?? '');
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
        setPassword(''); setExpanded(false);
      }
    } catch (error) { setError(error instanceof Error ? error.message : 'Could not connect to the server.'); }
    finally { setBusy(false); }
  }
  return <section className="surface account-card">
    <div><span className="sage-icon">{account ? <Cloud size={20}/> : <Smartphone size={19}/>}</span>
      <span><strong>{account ? 'Studying with server sync' : 'Studying on this device'}</strong>
        <small>{account ? account.email : 'No account required'}</small></span></div>
    {account && <p className="muted server-status" role="status">{syncing ? 'Syncing…' : status}</p>}
    {expanded ? <form onSubmit={event => void submit(event)} className="server-form">
      <h2>{capabilities ? register ? 'Create an account' : 'Sign in to your server' : 'Connect a server'}</h2>
      <label className="field">Server address<input type="url" placeholder="https://study.example.com" value={server} required
        onChange={event => { setServer(event.target.value); setCapabilities(undefined); setRegister(false); }} disabled={busy}/></label>
      {!!capabilities && <>
        <label className="field">Email<input type="email" autoComplete="username" required value={email} onChange={event => setEmail(event.target.value)}/></label>
        <label className="field">Password<input type="password" autoComplete={register ? 'new-password' : 'current-password'} required value={password}
          minLength={register ? 12 : undefined} onChange={event => setPassword(event.target.value)}/></label>
        {register && capabilities.registration === 'invite' && <label className="field">Invite code<input required value={invite} onChange={event => setInvite(event.target.value)}/></label>}
        {capabilities.registration === 'closed' && <p className="muted">Accounts are created by your server admin.</p>}
        {!account && <label className="check-line"><input type="checkbox" checked={copy} onChange={event => setCopy(event.target.checked)}/> Copy this device’s existing library and study history to the account</label>}
      </>}
      {error && <p role="alert" className="notice revisit">{error}</p>}
      <button className="primary wide" disabled={busy}>{busy ? 'Connecting…' : capabilities ? register ? 'Create account' : 'Sign in' : 'Continue'}<ArrowRight size={17}/></button>
      {capabilities && capabilities.registration !== 'closed' && <button type="button" className="plain" onClick={() => setRegister(!register)}>
        {register ? 'Use an existing account' : 'Create an account'}</button>}
      <button type="button" className="plain" onClick={() => setExpanded(false)}><ArrowLeft size={16}/>Cancel</button>
    </form> : account ? <div className="server-actions">
      <button className="outline" disabled={syncing} onClick={onSync}>Sync now</button>
      <button className="outline" onClick={() => setExpanded(true)}>Connection</button>
      <button className="plain" onClick={() => setDisconnecting(!disconnecting)}>Use this device only</button>
      {disconnecting && <div className="disconnect-block">
        <label className="check-line"><input type="checkbox" checked={keepCopy} onChange={event => setKeepCopy(event.target.checked)}/> Keep a copy of this account’s library on this device</label>
        <button className="outline" disabled={busy} onClick={() => {
          setBusy(true); setError('');
          void onDisconnect(keepCopy).catch(error => setError(error instanceof Error ? error.message : 'Could not switch modes.')).finally(() => setBusy(false));
        }}>Switch to device only</button>
        {error && <p role="alert" className="notice revisit">{error}</p>}
      </div>}
    </div> : <button className="outline wide" onClick={() => setExpanded(true)}>Connect a server to sync</button>}
  </section>;
}
