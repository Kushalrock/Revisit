import { useEffect, useState, type FormEvent } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Bell, ChevronRight } from 'lucide-react';

type Schedule = { enabled: boolean; hour: number; minute: number; days: number };
type ReminderState = Schedule & { allowed: boolean };
const nativeStudy = registerPlugin<{
  reminder(): Promise<ReminderState>;
  setReminder(schedule: Schedule): Promise<ReminderState>;
  haptic(input: { kind: 'acknowledge' | 'complete' }): Promise<void>;
}>('RevisitStudy');
export const nativeStudyAvailable = Capacitor.getPlatform() === 'android';
export function haptic(enabled: boolean | undefined, kind: 'acknowledge' | 'complete') {
  if (nativeStudyAvailable && enabled !== false) void nativeStudy.haptic({ kind }).catch(() => {});
}

const dayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const asTime = ({ hour, minute }: Schedule) => `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

export function ReminderSettings({ startOpen }: { startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const [stored, setStored] = useState<ReminderState>();
  const [time, setTime] = useState('08:00');
  const [days, setDays] = useState(127);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!nativeStudyAvailable) return;
    let active = true;
    const read = () => {
      if (document.visibilityState === 'hidden') return;
      void nativeStudy.reminder().then(value => {
        if (!active) return;
        setStored(value); setTime(asTime(value)); setDays(value.days);
      }).catch(() => { if (active) setError('Could not open reminder settings.'); });
    };
    read();
    document.addEventListener('visibilitychange', read);
    return () => { active = false; document.removeEventListener('visibilitychange', read); };
  }, []);
  async function save(enabled: boolean) {
    if (busy || !stored || enabled && (!time || !days)) return;
    const [hour, minute] = time ? time.split(':').map(Number) : [stored.hour, stored.minute];
    setBusy(true); setStatus(''); setError('');
    try {
      const next = await nativeStudy.setReminder({ enabled, hour, minute, days: days || stored.days });
      setStored(next);
      if (enabled && !next.allowed) setError('Allow Revisit notifications in Android Settings to turn on reminders.');
      else setStatus(enabled ? 'Reminder saved.' : 'Reminder turned off.');
    } catch { setError('Could not save the reminder. Try again.'); }
    finally { setBusy(false); }
  }
  function submit(event: FormEvent) { event.preventDefault(); void save(true); }
  return <section className="reminder-setting">
    <button className="row settings-row" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span className="sage-icon"><Bell size={18}/></span><span><strong>Reminders</strong><small>{
        !nativeStudyAvailable ? 'Available in the Android app'
          : stored?.enabled && stored.allowed ? `${asTime(stored)} · ${stored.days === 127 ? 'Every day'
            : dayLabels.filter((_, index) => stored.days & (1 << index)).join(', ')}`
            : stored?.enabled ? 'Notifications are blocked' : 'Off'}</small></span><ChevronRight size={18}/>
    </button>
    {open && <div className="sync-details">
      {!nativeStudyAvailable ? <p className="muted">Set a reminder in Revisit for Android to get a notification when the app is closed.</p>
        : <form onSubmit={submit}>
          <label className="field">Time<input type="time" required value={time} disabled={busy || !stored} onChange={event => setTime(event.target.value)}/></label>
          <fieldset className="reminder-days"><legend>Repeat on</legend><div className="chips">
            {dayLabels.map((day, index) => <button key={day} type="button" aria-pressed={!!(days & (1 << index))}
              disabled={busy || !stored} onClick={() => setDays(days ^ (1 << index))}>{day}</button>)}
          </div></fieldset>
          <p className="muted">Android may deliver your reminder after the selected time to save battery.</p>
          <div className="server-actions"><button className="outline" disabled={busy || !stored || !days || !time}>
            {stored?.enabled ? 'Update reminder' : 'Set reminder'}</button>
            {stored?.enabled && <button className="plain" type="button" disabled={busy} onClick={() => void save(false)}>Turn off</button>}</div>
        </form>}
      {status && <p className="muted" role="status">{status}</p>}
      {error && <p className="notice revisit" role="alert">{error}</p>}
    </div>}
  </section>;
}
