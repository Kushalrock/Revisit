import { useEffect, useState, type FormEvent } from 'react';
import { ChevronRight } from 'lucide-react';
import { accountProfile, updateAccount, type Account, type AccountField } from './cloud';

type Props = { account: Account; onUpdate: (previous: Account, next: Account) => void };
const labels = { name: 'Display name', email: 'Email address', password: 'Password' };

export function AccountProfile({ account, onUpdate }: Props) {
  const [editing, setEditing] = useState<AccountField>();
  const [value, setValue] = useState('');
  const [current, setCurrent] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();

  useEffect(() => {
    let mounted = true;
    void accountProfile(account).then(profile => {
      if (mounted && (profile.name !== (account.name ?? '') || profile.email !== account.email)) onUpdate(account, profile);
    }).catch(() => {});
    return () => { mounted = false; };
  }, [account, onUpdate]);

  function edit(field: AccountField) {
    setEditing(field); setCurrent(''); setConfirm(''); setFeedback(undefined);
    setValue(field === 'name' ? account.name ?? '' : field === 'email' ? account.email : '');
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editing || busy) return;
    if (editing === 'password' && value !== confirm) {
      setFeedback({ text: 'The new passwords do not match.', error: true });
      return;
    }
    setBusy(true); setFeedback(undefined);
    try {
      const next = await updateAccount(account, editing, value, current);
      onUpdate(account, next);
      setEditing(undefined); setCurrent(''); setConfirm(''); setValue('');
      setFeedback({ text: editing === 'email' ? 'Email updated. Use the new address the next time you sign in.' :
        editing === 'password' ? 'Password updated. Other devices will need to sign in again.' : 'Display name updated.' });
    } catch (error) {
      setFeedback({ text: error instanceof Error ? error.message : 'Could not update your account.', error: true });
    } finally { setBusy(false); }
  }

  return <section className="setting" aria-label="Account profile">
    <h2 className="kicker">Account profile</h2>
    {feedback && <p className={feedback.error ? 'notice revisit' : 'notice'} role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
    {editing ? <form className="surface collection-form" onSubmit={event => void save(event)}>
      <h3>Edit {labels[editing].toLowerCase()}</h3>
      <label className="field">{editing === 'password' ? 'New password' : labels[editing]}
        <input key={editing} type={editing === 'email' ? 'email' : editing === 'password' ? 'password' : 'text'}
          autoComplete={editing === 'password' ? 'new-password' : editing === 'email' ? 'email' : 'nickname'}
          minLength={editing === 'password' ? 12 : undefined} maxLength={editing === 'password' ? 72 : editing === 'email' ? 254 : 60}
          required={editing !== 'name'} value={value} onChange={event => setValue(event.target.value)}/>
      </label>
      {editing === 'password' && <label className="field">Confirm new password<input type="password" autoComplete="new-password"
        required value={confirm} onChange={event => setConfirm(event.target.value)}/></label>}
      {editing !== 'name' && <label className="field">Current password<input type="password" autoComplete="current-password"
        required value={current} onChange={event => setCurrent(event.target.value)}/></label>}
      <button className="primary wide" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
      <button className="plain" type="button" disabled={busy} onClick={() => {
        setEditing(undefined); setCurrent(''); setConfirm(''); setValue(''); setFeedback(undefined);
      }}>Cancel</button>
    </form> : <>
      <button className="row" onClick={() => edit('name')}><span><strong>Display name</strong><small>{account.name || 'Add a name'}</small></span><ChevronRight size={18}/></button>
      <button className="row" onClick={() => edit('email')}><span><strong>Email address</strong><small>{account.email}</small></span><ChevronRight size={18}/></button>
      <button className="row" onClick={() => edit('password')}><span>Change password</span><ChevronRight size={18}/></button>
      <p className="muted account-note">Your display name appears on collections you publish.</p>
    </>}
  </section>;
}
