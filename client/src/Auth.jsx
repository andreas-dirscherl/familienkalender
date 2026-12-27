import { useEffect, useRef, useState } from 'react'
import { api, post } from './api.js'
import './Auth.css'

function deviceName(device) {
  const date = new Date(device.createdAt).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })
  const agent = device.userAgent || ''
  const system = /iPad/i.test(agent) ? 'iPad' : /iPhone/i.test(agent) ? 'iPhone' : /Android/i.test(agent) ? 'Android'
    : /Windows/i.test(agent) ? 'Windows' : /Macintosh/i.test(agent) ? 'macOS' : /CrOS/i.test(agent) ? 'ChromeOS' : /Linux/i.test(agent) ? 'Linux' : 'Unbekanntes Gerät'
  const browser = /Edg\//i.test(agent) ? 'Edge' : /OPR\//i.test(agent) ? 'Opera' : /Firefox|FxiOS/i.test(agent) ? 'Firefox'
    : /Chrome|CriOS/i.test(agent) ? 'Chrome' : /Safari/i.test(agent) ? 'Safari' : ''
  return `${browser ? `${browser} · ` : ''}${system} · angemeldet ${date}`
}

function AuthShell({ children }) {
  return <main className="auth-page">
    <div className="auth-brand"><img src="/icon.svg" alt="" /><span>familien<span>kalender</span></span></div>
    <section className="auth-card">{children}</section>
  </main>
}

export function AuthGate({ children }) {
  const [phase, setPhase] = useState('loading')
  const [session, setSession] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [setupCode, setSetupCode] = useState('')
  const [code, setCode] = useState('')
  const [backup, setBackup] = useState(false)
  const [enrollment, setEnrollment] = useState(null)
  const [savedCodes, setSavedCodes] = useState(false)
  const [sessions, setSessions] = useState([])

  async function admit(replaceSessionId) {
    try {
      await post('/account/admit', replaceSessionId ? { replaceSessionId } : {})
      const current = await api('/account/status')
      if (!current.session?.approved) throw new Error('Die Anmeldung konnte nicht abgeschlossen werden.')
      setSession(current.session)
      setPassword('')
      setCode('')
      setEnrollment(null)
      setPhase('ready')
    } catch (err) {
      if (err.status !== 409) throw err
      setSessions(err.body.sessions)
      setPhase('devices')
    }
  }

  async function refresh() {
    const status = await api('/account/status')
    if (status.setupNeeded) return setPhase('bootstrap')
    if (!status.session) return setPhase('login')
    if (!status.session.twoFactorEnabled) return setPhase('enroll')
    if (!status.session.verified) return setPhase('challenge')
    if (!status.session.approved) return admit()
    setSession(status.session)
    setPhase('ready')
  }

  useEffect(() => {
    const expire = () => {
      setSession(null)
      setPassword('')
      setCode('')
      setEnrollment(null)
      setNotice('Die Sitzung ist abgelaufen oder wurde abgemeldet. Bitte melde dich erneut an.')
      setPhase('login')
    }
    window.addEventListener('calendar:session-expired', expire)
    return () => window.removeEventListener('calendar:session-expired', expire)
  }, [])

  useEffect(() => {
    let active = true
    api('/account/status').then(async status => {
      if (!active) return
      if (status.setupNeeded) setPhase('bootstrap')
      else if (!status.session) setPhase('login')
      else if (!status.session.twoFactorEnabled) setPhase('enroll')
      else if (!status.session.verified) setPhase('challenge')
      else if (!status.session.approved) await admit()
      else { setSession(status.session); setPhase('ready') }
    }).catch(err => { if (active) { setError(err.message); setPhase('error') } })
    return () => { active = false }
  }, [])

  async function run(action) {
    setBusy(true)
    setError('')
    try { await action() } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  function submit(action) {
    return event => { event.preventDefault(); run(action) }
  }

  async function signOut() {
    await post('/auth/sign-out', {})
    setSession(null)
    setPassword('')
    setCode('')
    setEnrollment(null)
    setPhase('login')
  }

  if (phase === 'ready') return children(session, signOut)
  return <AuthShell>
    {phase === 'loading' && <p role="status">Anmeldung wird geprüft …</p>}
    {phase === 'error' && <><h1>Anmeldung nicht verfügbar</h1><p>Die Verbindung oder Serverkonfiguration konnte nicht geprüft werden.</p><button className="secondary" disabled={busy} onClick={() => run(refresh)}>Erneut versuchen</button></>}
    {phase === 'bootstrap' && <><h1>Administratorkonto einrichten</h1><p>Lege das erste Konto mit dem Einrichtungscode aus der Serverkonfiguration an. Danach ist die Einrichtung gesperrt.</p>
      <form className="auth-form" onSubmit={submit(async () => {
        await post('/account/bootstrap', { code: setupCode, name, email, password })
        setSetupCode('')
        setPassword('')
        setNotice('Das Konto wurde erstellt. Melde dich an und richte den zweiten Faktor ein.')
        setPhase('login')
      })}>
        <label>Einrichtungscode<input required type="password" autoComplete="off" value={setupCode} onChange={event => setSetupCode(event.target.value)} /></label>
        <label>Name<input required maxLength={100} autoComplete="name" value={name} onChange={event => setName(event.target.value)} /></label>
        <label>E-Mail-Adresse<input required type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} /></label>
        <label>Passwort<input required type="password" minLength={14} maxLength={128} autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} /><small>Mindestens 14 Zeichen.</small></label>
        <button className="primary" disabled={busy}>Konto erstellen</button>
      </form></>}
    {phase === 'login' && <><h1>Willkommen zurück</h1><p>Melde dich an, um deine gemeinsamen Kalender zu öffnen.</p>
      <form className="auth-form" onSubmit={submit(async () => {
        let result
        try { result = await post('/auth/sign-in/email', { email, password }) } catch (err) {
          if (err.status === 401 || err.status === 400) throw new Error('Anmeldung fehlgeschlagen. Prüfe E-Mail-Adresse und Passwort.')
          throw err
        }
        setNotice('')
        if (result.twoFactorRedirect) { setPassword(''); setPhase('challenge') } else await refresh()
      })}>
        <label>E-Mail-Adresse<input required type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} /></label>
        <label>Passwort<input required type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} /></label>
        <button className="primary" disabled={busy}>Anmelden</button>
      </form></>}
    {phase === 'enroll' && <><h1>Authenticator einrichten</h1><p>Für jedes Konto ist eine Zwei-Faktor-Anmeldung erforderlich. Verwende eine Authenticator-App und bewahre die Wiederherstellungscodes sicher auf.</p>
      {!enrollment ? <form className="auth-form" onSubmit={submit(async () => {
        const result = await post('/auth/two-factor/enable', { password, method: 'totp' })
        const qr = await post('/account/totp-qr', { uri: result.totpURI })
        setEnrollment({ uri: result.totpURI, image: qr.image, codes: result.backupCodes })
        setPassword('')
      })}>
        <label>Passwort bestätigen<input required type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} /></label>
        <button className="primary" disabled={busy}>Einrichtung beginnen</button>
      </form> : <form className="auth-form" onSubmit={submit(async () => {
        await post('/auth/two-factor/verify-totp', { code })
        await refresh()
      })}>
        <img className="auth-qr" src={enrollment.image} width="240" height="240" alt="QR-Code zur Einrichtung der Authenticator-App" />
        <p>Alternativ diesen Schlüssel in der Authenticator-App eingeben: <code className="auth-secret">{new URL(enrollment.uri).searchParams.get('secret')}</code></p>
        <h2>Wiederherstellungscodes</h2><p>Jeder Code ist einmal verwendbar. Speichere sie jetzt an einem sicheren Ort; sie werden nicht erneut angezeigt.</p>
        <ul className="auth-codes">{enrollment.codes.map(item => <li key={item}><code>{item}</code></li>)}</ul>
        <label className="check-label"><input required type="checkbox" checked={savedCodes} onChange={event => setSavedCodes(event.target.checked)} /> Ich habe die Wiederherstellungscodes sicher gespeichert.</label>
        <label>Code aus der Authenticator-App<input required inputMode="numeric" autoComplete="one-time-code" value={code} onChange={event => setCode(event.target.value)} /></label>
        <button className="primary" disabled={busy}>Einrichtung bestätigen</button>
      </form>}</>}
    {phase === 'challenge' && <><h1>Anmeldung bestätigen</h1><p>{backup ? 'Gib einen deiner einmaligen Wiederherstellungscodes ein.' : 'Gib den aktuellen Code aus deiner Authenticator-App ein.'}</p>
      <form className="auth-form" onSubmit={submit(async () => {
        try { await post(backup ? '/auth/two-factor/verify-backup-code' : '/auth/two-factor/verify-totp', { code }) } catch (err) {
          if (err.status === 400 || err.status === 401) throw new Error('Der Code konnte nicht bestätigt werden. Bitte versuche es erneut.')
          throw err
        }
        await refresh()
      })}>
        <label>{backup ? 'Wiederherstellungscode' : 'Authenticator-Code'}<input required inputMode={backup ? 'text' : 'numeric'} autoComplete="one-time-code" value={code} onChange={event => setCode(event.target.value)} /></label>
        <button className="primary" disabled={busy}>Bestätigen</button>
        <button type="button" className="secondary" onClick={() => { setBackup(!backup); setCode('') }}>{backup ? 'Authenticator-Code verwenden' : 'Wiederherstellungscode verwenden'}</button>
      </form></>}
    {phase === 'devices' && <><h1>Gerät auswählen</h1><p>Für dieses Konto sind bereits vier Geräte angemeldet. Melde eines davon ab, um dieses Gerät zu verwenden.</p>
      <div className="auth-devices">{sessions.map(device => <div className="auth-device" key={device.id}><span>{deviceName(device)}</span><button className="secondary" disabled={busy} onClick={() => run(() => admit(device.id))}>Abmelden und fortfahren</button></div>)}</div></>}
    {notice && <p className="auth-message" role="status">{notice}</p>}
    {error && <p className="auth-error" role="alert">{error}</p>}
    {['enroll', 'challenge', 'devices'].includes(phase) && <button className="auth-back" disabled={busy} onClick={() => run(signOut)}>Zur Anmeldung zurück</button>}
  </AuthShell>
}

function applicationKey(value) {
  const padded = (value + '='.repeat((4 - value.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(padded), character => character.charCodeAt(0))
}

export function AccountDialog({ session, onClose, onSignOut }) {
  const dialog = useRef(null)
  const [sessions, setSessions] = useState([])
  const [users, setUsers] = useState([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState('user')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')

  async function load() {
    const [active, accounts] = await Promise.all([
      api('/account/sessions'),
      session.user.role === 'admin' ? api('/account/users') : Promise.resolve([]),
    ])
    setSessions(active)
    setUsers(accounts)
  }

  useEffect(() => {
    const element = dialog.current
    const previousFocus = document.activeElement
    element.showModal()
    let active = true
    Promise.all([api('/account/sessions'), session.user.role === 'admin' ? api('/account/users') : Promise.resolve([])])
      .then(([devices, accounts]) => { if (active) { setSessions(devices); setUsers(accounts) } })
      .catch(err => { if (active) setError(err.message) })
    return () => {
      active = false
      element.close()
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus()
    }
  }, [session.user.role])

  async function run(action) {
    setError('')
    setNotice('')
    setBusy(true)
    try { await action() } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  async function pushRegistration() {
    if (!window.isSecureContext || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      throw new Error('Dieser Browser unterstützt hier keine Push-Benachrichtigungen. HTTPS und ein kompatibler Browser sind erforderlich.')
    }
    const registration = await navigator.serviceWorker.getRegistration()
    if (!registration?.active) throw new Error('Der App-Dienst ist noch nicht bereit. Bitte lade die Seite neu.')
    return registration
  }

  return <dialog className="account-dialog" ref={dialog} onCancel={onClose} onKeyDown={event => {
    if (event.key === 'Escape') { event.preventDefault(); onClose() }
  }} aria-labelledby="account-title">
    <div className="account-heading"><div><h1 id="account-title">Konto & Geräte</h1><p>{session.user.name} · {session.user.email}</p></div><button className="icon-button" onClick={onClose} aria-label="Schließen"><svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button></div>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="auth-message" role="status">{notice}</p>}
    <section><h2>Angemeldete Geräte</h2><p>Maximal vier Geräte können gleichzeitig angemeldet sein.</p>
      <div className="auth-devices">{sessions.map(device => <div className="auth-device" key={device.id}><span>{deviceName(device)}{device.current && ' · Dieses Gerät'}</span><button className="secondary" disabled={busy} onClick={() => run(async () => {
        await api(`/account/sessions/${encodeURIComponent(device.id)}`, { method: 'DELETE' })
        if (device.current) await onSignOut()
        else { await load(); setNotice('Das Gerät wurde abgemeldet.') }
      })}>Abmelden</button></div>)}</div>
    </section>
    <section><h2>Benachrichtigungen</h2><p>Dieses Gerät kann eine allgemeine Meldung erhalten, wenn eine Anmeldung fehlschlägt. Dafür nutzt der Browser seinen Push-Dienst.</p>
      <div className="account-actions"><button className="secondary" disabled={busy} onClick={() => run(async () => {
        const registration = await pushRegistration()
        if (await Notification.requestPermission() !== 'granted') throw new Error('Benachrichtigungen wurden im Browser nicht erlaubt.')
        const { publicKey } = await api('/account/push-key')
        const subscription = await registration.pushManager.getSubscription() || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationKey(publicKey) })
        await post('/account/push-subscription', subscription.toJSON())
        setNotice('Benachrichtigungen sind für dieses Gerät aktiviert.')
      })}>Benachrichtigungen aktivieren</button>
      <button className="secondary" disabled={busy} onClick={() => run(async () => {
        const registration = await pushRegistration()
        await api('/account/push-subscription', { method: 'DELETE' })
        const subscription = await registration.pushManager.getSubscription()
        if (subscription && !await subscription.unsubscribe()) throw new Error('Die Anmeldung beim Push-Dienst konnte nicht entfernt werden.')
        setNotice('Benachrichtigungen sind für dieses Gerät deaktiviert.')
      })}>Deaktivieren</button></div>
    </section>
    <section><h2>Passwort ändern</h2><p>Andere Geräte werden nach der Änderung abgemeldet.</p>
      <form className="auth-form" onSubmit={event => { event.preventDefault(); run(async () => {
        await post('/auth/change-password', { currentPassword, newPassword, revokeOtherSessions: true })
        setCurrentPassword(''); setNewPassword(''); await load(); setNotice('Das Passwort wurde geändert.')
      }) }}>
        <label>Aktuelles Passwort<input type="password" required autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} /></label>
        <label>Neues Passwort<input type="password" required minLength={14} maxLength={128} autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} /><small>Mindestens 14 Zeichen.</small></label>
        <button className="secondary" disabled={busy}>Passwort ändern</button>
      </form>
    </section>
    {session.user.role === 'admin' && <section><h2>Konten verwalten</h2><p>Alle Konten nutzen dieselben Kalender. Neue Konten richten beim ersten Anmelden ihren eigenen zweiten Faktor ein.</p>
      <div className="auth-devices">{users.map(user => <div className="auth-device" key={user.id}><span>{user.name} · {user.email}<br /><small>{user.role === 'admin' ? 'Administration' : 'Mitglied'}{!user.twoFactorEnabled && ' · Zwei-Faktor-Anmeldung noch nicht eingerichtet'}</small></span>{user.id !== session.user.id && <button className="secondary" disabled={busy} onClick={() => {
        if (window.confirm(`Konto „${user.name}“ wirklich löschen?`)) run(async () => {
          await api(`/account/users/${encodeURIComponent(user.id)}`, { method: 'DELETE' }); await load(); setNotice('Das Konto wurde gelöscht.')
        })
      }}>Löschen</button>}</div>)}</div>
      <h3>Neues Konto</h3><form className="auth-form" onSubmit={event => { event.preventDefault(); run(async () => {
        await post('/account/users', { name, email, password, role })
        setName(''); setEmail(''); setPassword(''); setRole('user'); await load(); setNotice('Das Konto wurde erstellt.')
      }) }}>
        <label>Name<input required maxLength={100} value={name} onChange={event => setName(event.target.value)} /></label>
        <label>E-Mail-Adresse<input required type="email" value={email} onChange={event => setEmail(event.target.value)} /></label>
        <label>Vorläufiges Passwort<input required type="password" autoComplete="new-password" minLength={14} maxLength={128} value={password} onChange={event => setPassword(event.target.value)} /><small>Sicher und getrennt an die Person weitergeben.</small></label>
        <label>Rolle<select value={role} onChange={event => setRole(event.target.value)}><option value="user">Mitglied</option><option value="admin">Administration</option></select></label>
        <button className="secondary" disabled={busy}>Konto erstellen</button>
      </form>
    </section>}
    <button className="secondary" disabled={busy} onClick={() => run(onSignOut)}>Von diesem Gerät abmelden</button>
  </dialog>
}
