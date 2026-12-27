import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { birthday, birthdaysFor, EXTRA_PHOTOS, findMonthPhotos, loadFamilyPhotos } from './calendar.js'
import './App.css'

const PHOTO_DRAG = 'application/x-calendar-photo'
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
const GROUPS = ['Familie', 'Weitere Familie', 'Freunde']
const initialOptions = { year: new Date().getFullYear() + 1, format: 'A4', orientation: 'portrait', cover: true, count: 3 }

function Icon({ name }) {
  const paths = {
    settings: <><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" /><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06-1.6 2.77-.08-.02a1.7 1.7 0 0 0-1.8.65l-.05.07h-3.2l-.02-.08a1.7 1.7 0 0 0-1.63-1.2 1.7 1.7 0 0 0-1.63 1.2l-.02.08h-3.2l-.05-.07a1.7 1.7 0 0 0-1.8-.65l-.08.02-1.6-2.77.06-.06A1.7 1.7 0 0 0 3.44 15l-.08-.03v-3.2l.08-.03a1.7 1.7 0 0 0 .65-1.8l-.02-.08 1.6-2.77.08.02a1.7 1.7 0 0 0 1.8-.65l.05-.07h3.2l.02.08a1.7 1.7 0 0 0 3.26 0l.02-.08h3.2l.05.07a1.7 1.7 0 0 0 1.8.65l.08-.02 1.6 2.77-.06.06a1.7 1.7 0 0 0 .34 1.87l.08.03v3.2l-.08.03Z" transform="translate(0 -1)" /></>,
    moon: <path d="M20 14.2A8.3 8.3 0 0 1 9.8 4 8.3 8.3 0 1 0 20 14.2Z" />,
    sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" /></>,
    download: <><path d="M12 3v12m-4-4 4 4 4-4" /><path d="M5 17v3h14v-3" /></>,
    arrow: <><path d="M4 12h16" /><path d="m14 6 6 6-6 6" /></>,
    left: <path d="m15 18-6-6 6-6" />,
    right: <path d="m9 18 6-6-6-6" />,
    refresh: <><path d="M20 7v5h-5M4 17v-5h5" /><path d="M5.5 9a7 7 0 0 1 12-2L20 12M4 12l2.5 5a7 7 0 0 0 12-2" /></>,
    save: <><path d="M5 3h12l3 3v14H4V3h1Z" /><path d="M8 3v6h8V3M8 20v-7h8v7" /></>,
    image: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8" cy="9" r="1.5" /><path d="m4 18 5-5 3 3 3-4 5 6" /></>,
    close: <path d="M6 6l12 12M18 6 6 18" />,
  }
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>
}

function CalendarIllustration() {
  return <svg className="hero-art" viewBox="0 0 450 370" fill="none" aria-hidden="true">
    <path d="M70 285c-30-42-25-103 6-146C113 88 167 60 230 62c66 2 133 38 150 100 19 69-22 135-84 158-73 27-180 25-226-35Z" fill="#DFE9D9" />
    <path d="M67 244c17-17 30-42 32-68m-17 48c-12-5-18-14-18-25m28 6c3-14 11-22 22-26M355 119c-4-20-15-35-32-46m27 28c10-9 13-19 10-29m-20 14c-11-3-18-10-21-19" stroke="#799A80" strokeWidth="3" strokeLinecap="round" />
    <rect x="125" y="48" width="218" height="278" rx="12" fill="#2D4E40" transform="rotate(7 125 48)" />
    <rect x="104" y="37" width="218" height="278" rx="12" fill="#FFFDF8" stroke="#D8E0D4" strokeWidth="2" transform="rotate(-5 104 37)" />
    <g transform="rotate(-5 213 177)">
      <path d="M104 92h218" stroke="#E8EDE5" strokeWidth="2" />
      <path d="M153 43v18m120-18v18" stroke="#456B54" strokeWidth="7" strokeLinecap="round" />
      <rect x="125" y="109" width="176" height="102" rx="5" fill="#D5E4D7" />
      <circle cx="261" cy="135" r="13" fill="#DA9A75" />
      <path d="m125 196 51-47 41 37 26-21 58 38v8H125v-15Z" fill="#91B29A" />
      <path d="M125 204c30-20 58-19 86-5 32 16 59 12 90-3v15H125v-7Z" fill="#527C61" />
      <path d="M127 232h21m14 0h21m14 0h21m14 0h21m14 0h21M127 251h21m14 0h21m14 0h21m14 0h21m14 0h21M127 270h21m14 0h21m14 0h21m14 0h21m14 0h21" stroke="#D5DED4" strokeWidth="4" strokeLinecap="round" />
      <circle cx="208" cy="251" r="12" stroke="#C77C62" strokeWidth="2" />
    </g>
    <circle cx="356" cy="249" r="38" fill="#F0CFBA" />
    <path d="M356 264s-16-9-16-19a8 8 0 0 1 16-2 8 8 0 0 1 16 2c0 10-16 19-16 19Z" fill="#A85F4C" />
    <path d="M88 115h17m-8.5-8.5v17M345 45h14m-7-7v14" stroke="#C77C62" strokeWidth="2" strokeLinecap="round" />
  </svg>
}

async function api(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.error || 'Die Anfrage ist fehlgeschlagen.')
  }
  return response.json()
}

function CalendarPage({ month, options, people, photos, positions, cover = false, onDropPhoto }) {
  const days = new Date(options.year, month + 1, 0).getDate()
  const firstDay = (new Date(options.year, month, 1).getDay() + 6) % 7
  const cells = Array.from({ length: Math.ceil((firstDay + days) / 7) * 7 }, (_, index) => {
    const day = index - firstDay + 1
    return day > 0 && day <= days ? day : null
  })

  return <article className={`calendar-page ${cover ? 'cover-page' : ''}`}>
    {cover ? <>
      <div className="cover-title"><span>UNSERE ERINNERUNGEN</span><h1>{options.year}</h1><p>Ein Jahr voller besonderer Momente</p></div>
      <PhotoGrid photos={photos} positions={positions} />
    </> : <>
      <div className="page-heading"><div><span>UNSERE ERINNERUNGEN</span><h1>{MONTHS[month]}</h1></div><strong>{options.year}</strong></div>
      <PhotoGrid photos={photos} positions={positions} onDropPhoto={onDropPhoto} />
      <div className="calendar-grid" style={{ '--weeks': cells.length / 7 }}>
        {WEEKDAYS.map((day) => <div className="weekday" key={day}>{day}</div>)}
        {cells.map((day, index) => <div className={`calendar-day ${index % 7 > 4 ? 'weekend' : ''} ${!day ? 'empty' : ''}`} key={index}>
          {day && <><span className="day-number">{day}</span><div className="birthdays">
            {birthdaysFor(people, month, day, options.year).map((person) => <div className="birthday" key={person.id}>
              <img src={`/api/people/${encodeURIComponent(person.id)}/thumbnail`} alt="" />
              <span>{person.name} ({options.year - birthday(person).year})</span>
            </div>)}
          </div></>}
        </div>)}
      </div>
    </>}
  </article>
}

function PhotoGrid({ photos = [], positions = {}, onDropPhoto }) {
  const [over, setOver] = useState(null)
  // Photos from the suggestion list can be dropped on a photo (replace) or on the page itself (add).
  const droppable = (index) => onDropPhoto ? {
    onDragOver: (event) => {
      if (!Array.from(event.dataTransfer.types).includes(PHOTO_DRAG)) return
      event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'copy'; setOver(index)
    },
    onDragLeave: () => setOver(null),
    onDrop: (event) => {
      const id = event.dataTransfer.getData(PHOTO_DRAG)
      if (!id) return
      event.preventDefault(); event.stopPropagation(); setOver(null); onDropPhoto(index, id)
    },
  } : {}
  return <div className={`photo-grid photo-count-${photos.length} ${over === photos.length ? 'drop-over' : ''}`} {...droppable(photos.length)}>
    {photos.length ? photos.map((photo, index) => <img key={photo.id} className={over === index ? 'drop-over' : ''} {...droppable(index)} src={`/api/assets/${encodeURIComponent(photo.id)}/thumbnail`} decoding="async" alt="" style={{ objectPosition: `${positions[photo.id]?.x ?? 50}% ${positions[photo.id]?.y ?? 50}%` }} />) : <div className="photo-placeholder">Platz für schöne Erinnerungen</div>}
  </div>
}

function Settings({ config, onClose, onSaved, onboarding = false }) {
  const [url, setUrl] = useState(config.serverUrl || '')
  const [key, setKey] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(save) {
    setBusy(true)
    setStatus('')
    try {
      const values = { serverUrl: url.trim(), apiKey: key }
      if (save) {
        await api('/test', { method: 'POST', body: JSON.stringify(values) })
        await onSaved(await api('/config', { method: 'PUT', body: JSON.stringify({ ...config, ...values }) }))
      } else {
        await api('/test', { method: 'POST', body: JSON.stringify(values) })
        setStatus('Verbindung erfolgreich!')
      }
    } catch (error) {
      setStatus(error.message)
    } finally {
      setBusy(false)
    }
  }
  return <div className="modal-backdrop"><div className="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
    <div className="modal-heading"><div><span className="eyebrow">{onboarding ? 'Willkommen' : 'Einstellungen'}</span><h2 id="settings-title">Mit Immich verbinden</h2></div>{!onboarding && <button className="icon-button" onClick={onClose} aria-label="Schließen"><Icon name="close" /></button>}</div>
    <p>Verbinde deinen Kalender mit deiner eigenen Immich-Instanz. Dein API-Key bleibt auf dem Server.</p>
    <label>Immich-Server-URL<input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="http://immich:2283" type="url" /></label>
    <label>API-Key<input value={key} onChange={(event) => setKey(event.target.value)} type="password" autoComplete="new-password" placeholder={config.configured ? 'Bei neuer Server-URL erneut eingeben' : 'Dein Immich API-Key'} /></label>
    <p className="hint">Erstelle in Immich unter Konto → API-Schlüssel einen Schlüssel mit den Berechtigungen <code>person.read</code>, <code>album.read</code>, <code>asset.read</code>, <code>asset.view</code> und <code>asset.download</code>.</p>
    {status && <p className="status" role="status">{status}</p>}
    <div className="actions"><button className="secondary" disabled={busy} onClick={() => submit(false)}>Verbindung testen</button><button className="primary" disabled={busy || !url || (!config.configured && !key)} onClick={() => submit(true)}>{busy ? 'Bitte warten …' : 'Speichern & verbinden'}</button></div>
  </div></div>
}

function formatBirthDate(value) {
  return value.slice(0, 10).split('-').reverse().join('.')
}

function formatDateTime(value) {
  return new Date(value).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })
}

function AlbumPicker({ albums, selectedIds, loading, onToggle, onClear }) {
  const [search, setSearch] = useState('')
  const sorted = useMemo(() => [...albums].sort((a, b) => (a.albumName || '').localeCompare(b.albumName || '', 'de', { numeric: true })), [albums])
  const term = search.trim().toLocaleLowerCase('de')
  const visible = term ? sorted.filter((album) => (album.albumName || '').toLocaleLowerCase('de').includes(term)) : sorted
  const chosen = sorted.filter((album) => selectedIds.includes(album.id))
  return <div className="card album-picker">
    <h2>Alben <span className="optional">optional</span> <span className="count">{albums.length}</span></h2>
    <p>Nur Fotos aus ausgewählten Alben verwenden. Ohne Auswahl werden alle passenden Fotos durchsucht.</p>
    <div className="album-toolbar">
      {albums.length > 6 && <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Album suchen …" aria-label="Album suchen" />}
      <span className="album-summary">{chosen.length ? `${chosen.length} ausgewählt` : 'Alle Fotos werden durchsucht'}</span>
      {chosen.length > 0 && <button className="secondary" onClick={onClear}>Auswahl aufheben</button>}
    </div>
    {chosen.length > 0 && <div className="album-chips">{chosen.map((album) => <button key={album.id} className="chip" onClick={() => onToggle(album.id, false)} aria-label={`${album.albumName} entfernen`}>{album.albumName} <span aria-hidden="true">×</span></button>)}</div>}
    <div className="album-grid">
      {visible.map((album) => {
        const checked = selectedIds.includes(album.id)
        return <label className={`album-card ${checked ? 'selected' : ''}`} key={album.id}>
          <input type="checkbox" checked={checked} onChange={(event) => onToggle(album.id, event.target.checked)} />
          {album.albumThumbnailAssetId ? <img src={`/api/assets/${encodeURIComponent(album.albumThumbnailAssetId)}/thumbnail`} loading="lazy" alt="" /> : <span className="album-placeholder"><Icon name="image" /></span>}
          <span className="album-name"><strong>{album.albumName || 'Ohne Namen'}</strong>{Number.isInteger(album.assetCount) && <small>{album.assetCount} {album.assetCount === 1 ? 'Element' : 'Elemente'}</small>}</span>
          <span className="album-check" aria-hidden="true">{checked ? '✓' : ''}</span>
        </label>
      })}
      {!visible.length && <p className="zone-empty">{loading ? 'Alben werden geladen …' : albums.length ? 'Kein Album passt zur Suche.' : 'Keine Alben gefunden.'}</p>}
    </div>
  </div>
}

function PeopleBoard({ people, groups, loading, saving, syncedAt, syncing, complete, onSync, onAssign }) {
  const [search, setSearch] = useState('')
  const [dragId, setDragId] = useState(null)
  const [over, setOver] = useState(null)
  const sorted = useMemo(() => [...people].sort((a, b) => a.name.localeCompare(b.name, 'de')), [people])
  const term = search.trim().toLocaleLowerCase('de')
  const lists = useMemo(() => {
    const result = { pool: [], ...Object.fromEntries(GROUPS.map((group) => [group, []])) }
    for (const person of sorted) {
      const group = GROUPS.includes(groups[person.id]) ? groups[person.id] : 'pool'
      if (group !== 'pool' || !term || person.name.toLocaleLowerCase('de').includes(term)) result[group].push(person)
    }
    return result
  }, [sorted, groups, term])
  const poolTotal = sorted.filter((person) => !GROUPS.includes(groups[person.id])).length

  function zone(key, title, hint) {
    const target = key === 'pool' ? null : key
    const items = lists[key]
    return <section key={key} className={`drop-zone ${key === 'pool' ? 'pool' : ''} ${over === key ? 'over' : ''}`} aria-label={title}
      onDragOver={(event) => { if (dragId) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setOver(key) } }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(null) }}
      onDrop={(event) => { event.preventDefault(); setOver(null); if (dragId) onAssign(dragId, target); setDragId(null) }}>
      <h3>{title} <span className="count">{key === 'pool' && term ? `${items.length} von ${poolTotal}` : items.length}</span></h3>
      {key === 'pool' && <input type="search" className="people-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Person suchen …" aria-label="Person suchen" />}
      <div className="zone-items">
        {items.map((person) => <div className={`person-chip ${dragId === person.id ? 'dragging' : ''}`} key={person.id} draggable
          onDragStart={(event) => { event.dataTransfer.setData('text/plain', person.id); event.dataTransfer.effectAllowed = 'move'; setDragId(person.id) }}
          onDragEnd={() => { setDragId(null); setOver(null) }}>
          <img className="avatar" loading="lazy" src={`/api/people/${encodeURIComponent(person.id)}/thumbnail`} alt="" />
          <div className="person-info"><strong>{person.name}</strong><small>{formatBirthDate(person.birthDate)}</small></div>
          <select aria-label={`Gruppe für ${person.name}`} value={target || ''} onChange={(event) => onAssign(person.id, event.target.value || null)}>
            <option value="">Zur Auswahl</option>{GROUPS.map((group) => <option key={group}>{group}</option>)}
          </select>
        </div>)}
        {!items.length && <p className="zone-empty">{hint}</p>}
      </div>
    </section>
  }

  return <div className="card people-board">
    <h2>Personen {saving && <span className="count">speichert …</span>}</h2>
    <p>Es werden nur Personen mit Geburtstag in Immich angezeigt. Ziehe Personen in eine Gruppe – nur zugeordnete Personen erscheinen im Kalender. Die Zuordnung wird automatisch gespeichert.</p>
    <div className="sync-bar"><span>{syncing ? `Weitere Personen werden aus Immich nachgeladen … (${people.length} mit Geburtstag gefunden)` : !complete ? 'Die Synchronisation mit Immich ist unvollständig – bitte erneut synchronisieren.' : syncedAt ? `Zuletzt mit Immich synchronisiert: ${formatDateTime(syncedAt)}` : 'Noch nicht mit Immich synchronisiert.'}</span><button className="secondary" disabled={syncing || loading} onClick={onSync}><Icon name="refresh" />{syncing ? 'Synchronisiere …' : 'Neu synchronisieren'}</button></div>
    {zone('pool', 'Zur Auswahl', loading || syncing ? 'Personen werden aus Immich geladen …' : people.length ? 'Keine Person passt zur Suche.' : 'Keine Personen mit Geburtstag gefunden.')}
    <div className="group-zones">{GROUPS.map((group) => zone(group, group, 'Hierher ziehen'))}</div>
  </div>
}

export default function App() {
  const reducedMotion = useReducedMotion()
  const [config, setConfig] = useState(null)
  const [people, setPeople] = useState([])
  const [albums, setAlbums] = useState([])
  const [step, setStep] = useState(0)
  const [settings, setSettings] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [loadingLists, setLoadingLists] = useState(false)
  const [syncedAt, setSyncedAt] = useState(null)
  const [peopleSyncing, setPeopleSyncing] = useState(false)
  const [peopleComplete, setPeopleComplete] = useState(true)
  const [drafts, setDrafts] = useState([])
  const [draftId, setDraftId] = useState(null)
  const [draftName, setDraftName] = useState('')
  const [draftPeople, setDraftPeople] = useState(null)
  const [draftState, setDraftState] = useState('')
  const [dirtyTick, setDirtyTick] = useState(0)
  const [progress, setProgress] = useState(0)
  const [installEvent, setInstallEvent] = useState(null)
  const configRef = useRef(null)
  const saveChain = useRef(Promise.resolve())
  const pendingSaves = useRef(0)
  const [printing, setPrinting] = useState(false)
  const [generated, setGenerated] = useState(false)
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'light')
  const [options, setOptions] = useState(() => {
    try { return { ...initialOptions, ...JSON.parse(localStorage.getItem('calendarOptions') || '{}') } } catch { return initialOptions }
  })
  const [month, setMonth] = useState(0)
  const emptyMonths = () => Array.from({ length: 12 }, () => [])
  const [suggestions, setSuggestions] = useState(emptyMonths)
  const [selected, setSelected] = useState(emptyMonths)
  const [positions, setPositions] = useState({})
  const [editing, setEditing] = useState(null)

  function applyPeople(data) {
    setPeople(data.people)
    setSyncedAt(data.syncedAt)
    setPeopleSyncing(Boolean(data.syncing))
    setPeopleComplete(Boolean(data.complete))
  }
  async function loadData() {
    setLoadingLists(true)
    const report = (err) => setError(err.message)
    await Promise.all([
      api('/people').then(applyPeople).catch(report),
      api('/albums').then(setAlbums).catch(report),
    ])
    setLoadingLists(false)
  }
  async function syncPeople() {
    setPeopleSyncing(true)
    try { applyPeople(await api('/people/sync', { method: 'POST' })) } catch (err) { setPeopleSyncing(false); setError(err.message) }
  }
  // The server loads the remaining people from Immich in the background; pick them up as they arrive.
  useEffect(() => {
    if (!peopleSyncing) return undefined
    const timer = setInterval(() => { api('/people').then(applyPeople).catch(() => setPeopleSyncing(false)) }, 2500)
    return () => clearInterval(timer)
  }, [peopleSyncing])
  async function refreshDrafts() {
    try { setDrafts(await api('/drafts')) } catch (err) { setError(err.message) }
  }
  useEffect(() => {
    api('/config').then((value) => {
      applyConfig(value)
      if (value.configured) loadData()
    }).catch((err) => setError(err.message))
    refreshDrafts()
  }, [])
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('theme', theme) }, [theme])
  useEffect(() => {
    const onPrompt = (event) => { event.preventDefault(); setInstallEvent(event) }
    const onInstalled = () => setInstallEvent(null)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled) }
  }, [])
  async function installApp() {
    installEvent.prompt()
    await installEvent.userChoice
    setInstallEvent(null)
  }
  useEffect(() => { localStorage.setItem('calendarOptions', JSON.stringify(options)) }, [options])
  const family = useMemo(() => people.filter((person) => config?.groups?.[person.id] === 'Familie'), [people, config])
  const liveCalendarPeople = useMemo(() => people.filter((person) => config?.groups?.[person.id]), [people, config])
  // An opened draft keeps the people it was created with, independent of later changes to the groups.
  const calendarPeople = draftPeople ?? liveCalendarPeople

  function applyConfig(value) {
    configRef.current = value
    setConfig(value)
  }
  // Changes are applied immediately and sent to the server one after another, so quick successive drops are never lost.
  function updateConfig(patch) {
    const next = { ...configRef.current, ...patch }
    applyConfig(next)
    setGenerated(false)
    setSaving(true)
    pendingSaves.current++
    saveChain.current = saveChain.current
      .then(() => api('/config', { method: 'PUT', body: JSON.stringify(next) }))
      .catch((err) => {
        setError(err.message)
        return api('/config').then(applyConfig).catch(() => {})
      })
      .finally(() => { if (--pendingSaves.current === 0) setSaving(false) })
  }
  function assignPerson(personId, group) {
    const groups = { ...configRef.current.groups }
    if (group) groups[personId] = group
    else delete groups[personId]
    updateConfig({ groups })
  }
  function toggleAlbum(albumId, checked) {
    const current = configRef.current.albumIds || []
    updateConfig({ albumIds: checked ? [...current, albumId] : current.filter((id) => id !== albumId) })
  }
  function touch() { setDirtyTick((tick) => tick + 1) }
  function draftBody({ name, people: draftPeopleList, selected: draftSelected, suggestions: draftSuggestions, positions: draftPositions }) {
    return JSON.stringify({
      name: name.trim() || `Kalender ${options.year}`,
      options: { year: options.year, format: options.format, orientation: options.orientation, cover: options.cover, count: Number(options.count) },
      people: draftPeopleList.map(({ id, name: personName, birthDate }) => ({ id, name: personName, birthDate: birthDate.slice(0, 10) })),
      months: draftSelected.map((items, index) => ({
        selected: items.map((photo) => photo.id),
        suggestions: draftSuggestions[index].map((photo) => photo.id),
        positions: draftPositions[index] || {},
      })),
    })
  }
  async function storeDraft(body) {
    const saved = draftId
      ? await api(`/drafts/${draftId}`, { method: 'PUT', body })
      : await api('/drafts', { method: 'POST', body })
    setDraftId(saved.id)
    if (!draftName.trim()) setDraftName(saved.name)
    setDraftState('saved')
    refreshDrafts()
  }
  async function saveDraft() {
    setDraftState('saving')
    try {
      await storeDraft(draftBody({ name: draftName, people: calendarPeople, selected, suggestions, positions }))
    } catch (err) { setDraftState(''); setError(err.message) }
  }
  // Changes to an existing draft are stored automatically shortly after the last edit.
  useEffect(() => {
    if (!dirtyTick || !draftId) return undefined
    const timer = setTimeout(saveDraft, 1200)
    return () => clearTimeout(timer)
  }, [dirtyTick])
  async function openDraft(id) {
    setError(''); setNotice('')
    try {
      const draft = await api(`/drafts/${id}`)
      setOptions({ ...initialOptions, ...draft.options })
      setDraftPeople(draft.people)
      setSelected(draft.months.map((entry) => entry.selected.map((photoId) => ({ id: photoId }))))
      setSuggestions(draft.months.map((entry) => entry.suggestions.map((photoId) => ({ id: photoId }))))
      setPositions(Object.fromEntries(draft.months.map((entry, index) => [index, entry.positions])))
      setDraftId(draft.id)
      setDraftName(draft.name)
      setDraftState('saved')
      setMonth(0)
      setEditing(null)
      setGenerated(true)
      setStep(3)
    } catch (err) { setError(err.message) }
  }
  function newCalendar() {
    setDraftId(null); setDraftName(''); setDraftPeople(null); setDraftState('')
    setSelected(emptyMonths()); setSuggestions(emptyMonths()); setPositions({})
    setGenerated(false); setEditing(null); setMonth(0); setStep(1)
  }
  async function deleteDraft(draft) {
    if (!window.confirm(`Entwurf „${draft.name}“ wirklich löschen?`)) return
    try {
      await api(`/drafts/${draft.id}`, { method: 'DELETE' })
      if (draft.id === draftId) { setDraftId(null); setDraftState('') }
      refreshDrafts()
    } catch (err) { setError(err.message) }
  }
  async function printCalendar() {
    setPrinting(true)
    // Wait until all images are decoded so the print preview does not have to load anything; broken or slow images are skipped.
    const settle = (image) => Promise.race([image.decode().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 30000))])
    await Promise.all([...document.querySelectorAll('.print-only img')].map(settle))
    setPrinting(false)
    window.print()
  }
  async function generate() {
    setBusy(true); setError(''); setNotice(''); setProgress(0)
    try {
      const albumIds = config.albumIds || []
      const search = (personIds, extra = {}) => api('/assets/search', { method: 'POST', body: JSON.stringify({ personIds, albumIds, ...extra }) })
      const familyPhotos = await loadFamilyPhotos(family, search)
      const results = Array.from({ length: 12 })
      let next = 0
      let done = 0
      const worker = async () => {
        while (next < 12) {
          const m = next++
          results[m] = await findMonthPhotos(liveCalendarPeople, family, m, options.year, albumIds, search, familyPhotos)
          setProgress(++done)
        }
      }
      await Promise.all([worker(), worker(), worker()])
      const chosen = results.map((items) => items.slice(0, Number(options.count)))
      setDraftPeople(null)
      setSuggestions(results)
      setSelected(chosen)
      setPositions({})
      setMonth(0)
      setEditing(null)
      setGenerated(true)
      setStep(3)
      try {
        await storeDraft(draftBody({ name: draftName, people: liveCalendarPeople, selected: chosen, suggestions: results, positions: {} }))
      } catch (err) { setError(`Der Entwurf konnte nicht gespeichert werden: ${err.message}`) }
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  function choosePhoto(index, photo) {
    setSelected((current) => current.map((items, m) => {
      if (m !== month || items.some((item, i) => item.id === photo.id && i !== index)) return items
      return items.map((item, i) => i === index ? photo : item)
    }))
    setEditing(null)
    touch()
  }
  function addPhoto(photo) {
    if (photos.length >= options.count) return setNotice('Der Kalender ist voll. Ziehe das Foto auf das Bild, das ersetzt werden soll.')
    setSelected((current) => current.map((items, m) => m === month && !items.some((item) => item.id === photo.id) ? [...items, photo] : items))
    touch()
  }
  function dropPhoto(index, photoId) {
    const photo = (suggestions[month] || []).find((item) => item.id === photoId)
    if (!photo) return
    if (index < photos.length) choosePhoto(index, photo)
    else addPhoto(photo)
  }
  function pickCandidate(photo) {
    if (editing !== null && photos[editing]) choosePhoto(editing, photo)
    else addPhoto(photo)
  }
  function shufflePhoto(index) {
    const choices = suggestions[month].filter((photo) => !selected[month].some((item) => item.id === photo.id))
    if (choices.length) choosePhoto(index, choices[Math.floor(Math.random() * choices.length)])
    else setNotice('Keine weiteren passenden Fotos für diesen Monat gefunden.')
  }
  const photos = selected[month] || []
  const candidates = (suggestions[month] || []).filter((photo) => !photos.some((item) => item.id === photo.id)).slice(0, EXTRA_PHOTOS)
  const selectedPhoto = editing === null ? null : photos[editing]
  const nav = ['Start', 'Personen & Alben', 'Kalender', 'Vorschau']

  return <div className="app">
    <header className="topbar no-print"><button className="brand" onClick={() => setStep(0)}><img className="brand-icon" src="/icon.svg" alt="" /><span>familien<span>kalender</span></span></button><div className="top-actions">{installEvent && <button className="secondary" onClick={installApp} aria-label="App installieren"><Icon name="download" /><span>App installieren</span></button>}<button className="icon-button" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label={theme === 'light' ? 'Dunkles Farbschema aktivieren' : 'Helles Farbschema aktivieren'}><Icon name={theme === 'light' ? 'moon' : 'sun'} /></button><button className="secondary" onClick={() => setSettings(true)} aria-label="Einstellungen"><Icon name="settings" /><span>Einstellungen</span></button></div></header>
    <main className="workspace no-print">
      <nav className="steps" aria-label="Kalender erstellen">{nav.map((label, index) => <button key={label} className={index === step ? 'active' : ''} aria-current={index === step ? 'step' : undefined} disabled={index === 3 && !generated} onClick={() => setStep(index)}><span>{index + 1}</span>{label}</button>)}</nav>
      {error && <div className="alert" role="alert">{error}<button onClick={() => setError('')} aria-label="Meldung schließen">×</button></div>}
      {notice && <div className="notice" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Meldung schließen">×</button></div>}
      <AnimatePresence mode="wait"><motion.section key={step} initial={reducedMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={reducedMotion ? undefined : { opacity: 0, y: -8 }} transition={{ duration: reducedMotion ? 0 : 0.18 }}>
        {step === 0 && <><div className="hero"><div className="hero-copy"><span className="hero-label">Dein persönlicher Fotokalender</span><h1>Die schönsten Tage <span>im Blick.</span></h1><p>Gestalte einen Geburtstagskalender mit den Menschen und Erinnerungen, die dir wichtig sind – direkt aus deiner Immich-Mediathek.</p><button className="primary large" onClick={() => setStep(1)}>Kalender gestalten <Icon name="arrow" /></button><div className="hero-notes"><span>Für deine Lieblingsmenschen</span><span>Mit deinen eigenen Fotos</span></div></div><div className="hero-visual"><CalendarIllustration /></div></div>
          <div className="card drafts"><div className="drafts-heading"><h2>Entwürfe <span className="count">{drafts.length}</span></h2><button className="secondary" onClick={newCalendar}>+ Neuer Kalender</button></div>
            {drafts.length ? <div className="draft-list">{drafts.map((draft) => <div className={`draft-row ${draft.id === draftId ? 'active' : ''}`} key={draft.id}><div className="person-info"><strong>{draft.name}</strong><small>Kalender {draft.year} · zuletzt bearbeitet {formatDateTime(draft.updatedAt)}{draft.id === draftId ? ' · geöffnet' : ''}</small></div><button className="primary" onClick={() => openDraft(draft.id)}>Weiter bearbeiten</button><button className="secondary" onClick={() => deleteDraft(draft)} aria-label={`Entwurf ${draft.name} löschen`}>Löschen</button></div>)}</div> : <p>Noch keine Entwürfe. Jeder erstellte Kalender wird automatisch als Entwurf gespeichert und kann hier später weiterbearbeitet werden.</p>}
          </div></>}
        {step === 1 && <><div className="section-heading"><div><span className="eyebrow">Personen & Alben</span><h1>Deine Menschen</h1><p>Ordne Personen einer Gruppe zu und wähle auf Wunsch Alben als Fotoquelle.</p></div></div>
          <PeopleBoard people={people} groups={config?.groups || {}} loading={loadingLists} saving={saving} syncedAt={syncedAt} syncing={peopleSyncing} complete={peopleComplete} onSync={syncPeople} onAssign={assignPerson} />
          <AlbumPicker albums={albums} selectedIds={config?.albumIds || []} loading={loadingLists} onToggle={toggleAlbum} onClear={() => updateConfig({ albumIds: [] })} /><div className="bottom-actions"><button className="secondary" onClick={() => setStep(0)}>Zurück</button><button className="primary" onClick={() => setStep(2)}>Weiter zum Kalender <Icon name="arrow" /></button></div></>}
        {step === 2 && <><div className="section-heading"><div><span className="eyebrow">Kalender gestalten</span><h1>Dein Kalender</h1><p>Wähle das passende Format für deine Erinnerungen.</p></div></div><div className="card options-grid">
          <label>Kalenderjahr<input type="number" min="1900" max="9999" value={options.year} onChange={(event) => { setOptions({ ...options, year: Number(event.target.value) }); setGenerated(false) }} /></label>
          <label>Papierformat<select value={options.format} onChange={(event) => { setOptions({ ...options, format: event.target.value }); setGenerated(false) }}><option>A4</option><option>A5</option></select></label>
          <label>Ausrichtung<select value={options.orientation} onChange={(event) => { setOptions({ ...options, orientation: event.target.value }); setGenerated(false) }}><option value="portrait">Hochformat</option><option value="landscape">Querformat</option></select></label>
          <label>Fotos pro Monat<select value={options.count} onChange={(event) => { setOptions({ ...options, count: Number(event.target.value) }); setGenerated(false) }}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
          <label className="check-label"><input type="checkbox" checked={options.cover} onChange={(event) => { setOptions({ ...options, cover: event.target.checked }); setGenerated(false) }} /> Deckblatt hinzufügen</label></div><div className="bottom-actions"><button className="secondary" onClick={() => setStep(1)}>Zurück</button><button className="primary" disabled={busy || !Number.isInteger(options.year) || options.year < 1900 || options.year > 9999} onClick={generate}>{busy ? `Fotos werden gesucht … (${progress}/12)` : 'Vorschau erstellen'}{!busy && <Icon name="arrow" />}</button></div></>}
        {step === 3 && <><div className="section-heading preview-heading"><div><span className="eyebrow">Kalender prüfen</span><h1>Deine Vorschau</h1><p>Gestalte jeden Monat und drucke anschließend deinen Kalender.</p></div><button className="primary" disabled={printing} onClick={printCalendar}><Icon name="download" />{printing ? 'Bilder werden geladen …' : 'Drucken / PDF speichern'}</button></div>
          <div className="card draft-bar"><label>Entwurf<input value={draftName} maxLength={100} placeholder={`Kalender ${options.year}`} onChange={(event) => { setDraftName(event.target.value); touch() }} /></label><button className="secondary" disabled={draftState === 'saving'} onClick={saveDraft}><Icon name="save" />{draftState === 'saving' ? 'Speichert …' : 'Entwurf speichern'}</button><span className="hint">{draftId ? (draftState === 'saving' ? 'Änderungen werden gespeichert …' : 'Änderungen werden automatisch im Entwurf gespeichert.') : 'Noch nicht als Entwurf gespeichert.'}</span></div>
          <div className="preview-toolbar"><button className="secondary" aria-label="Vorheriger Monat" onClick={() => { setMonth((month + 11) % 12); setEditing(null) }}><Icon name="left" /></button><strong>{MONTHS[month]} {options.year}</strong><button className="secondary" aria-label="Nächster Monat" onClick={() => { setMonth((month + 1) % 12); setEditing(null) }}><Icon name="right" /></button></div>
          <div className={`preview-layout ${options.orientation}`}><div className={`preview-wrap ${options.format.toLowerCase()} ${options.orientation}`}><CalendarPage month={month} options={options} people={calendarPeople} photos={photos} positions={positions[month]} onDropPhoto={dropPhoto} /></div>
            <div className="card candidates"><h2>Weitere Fotos für {MONTHS[month]} <span className="count">{candidates.length}</span></h2><p>Ziehe ein Foto auf ein Bild im Kalender, um es zu ersetzen{photos.length < options.count ? ' oder auf die Seite, um es hinzuzufügen' : ''}. Ein Klick ersetzt das unten ausgewählte Foto.</p>
              <div className="suggestions">{candidates.map((photo) => <div className="candidate" role="button" tabIndex={0} key={photo.id} draggable onDragStart={(event) => { event.dataTransfer.setData(PHOTO_DRAG, photo.id); event.dataTransfer.effectAllowed = 'copy' }} onClick={() => pickCandidate(photo)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pickCandidate(photo) } }} aria-label="Dieses Foto verwenden"><img src={`/api/assets/${encodeURIComponent(photo.id)}/thumbnail`} loading="lazy" draggable={false} alt="" /></div>)}{!candidates.length && <p>Keine weiteren Fotos für diesen Monat gefunden.</p>}</div></div></div>
          <div className="card"><h2>Fotos bearbeiten</h2><p>Wähle ein Foto aus, um den Bildausschnitt anzupassen oder es auszutauschen.</p><div className="photo-editor">{photos.map((photo, index) => <div className="edit-photo" key={photo.id}><button onClick={() => setEditing(index)} aria-label={`Foto ${index + 1} bearbeiten`}><img src={`/api/assets/${encodeURIComponent(photo.id)}/thumbnail`} alt="" /></button><button className="secondary" onClick={() => shufflePhoto(index)}><Icon name="refresh" /> Würfeln</button></div>)}{!photos.length && <p>Keine passenden Fotos gefunden. Prüfe Geburtstage, Familien-Zuordnung und Album-Auswahl.</p>}</div>
            {selectedPhoto && <div className="edit-panel"><h3>Foto {editing + 1} anpassen</h3>{['x', 'y'].map((axis) => <label key={axis}>{axis === 'x' ? 'Horizontal' : 'Vertikal'}<input type="range" min="0" max="100" value={positions[month]?.[selectedPhoto.id]?.[axis] ?? 50} onChange={(event) => { setPositions({ ...positions, [month]: { ...positions[month], [selectedPhoto.id]: { ...positions[month]?.[selectedPhoto.id], [axis]: Number(event.target.value) } } }); touch() }} /></label>)}</div>}
          </div><div className="bottom-actions"><button className="secondary" onClick={() => setStep(2)}>Kalender ändern</button><span className="hint">Im Druckdialog „Als PDF speichern“ wählen. Kopf- und Fußzeilen deaktivieren.</span></div></>}
      </motion.section></AnimatePresence>
    </main>
    <div className="print-only"><style>{`@page { size: ${options.format} ${options.orientation}; margin: 0; } @media print { .calendar-page { width: ${options.format === 'A4' ? (options.orientation === 'portrait' ? 210 : 297) : (options.orientation === 'portrait' ? 148 : 210)}mm; height: ${options.format === 'A4' ? (options.orientation === 'portrait' ? 297 : 210) : (options.orientation === 'portrait' ? 210 : 148)}mm; } }`}</style>{options.cover && <CalendarPage cover month={0} options={options} people={calendarPeople} photos={selected.find((items) => items.length) || []} positions={positions[selected.findIndex((items) => items.length)]} />}{MONTHS.map((_, index) => <CalendarPage key={index} month={index} options={options} people={calendarPeople} photos={selected[index]} positions={positions[index]} />)}</div>
    {config && (!config.configured || settings) && <Settings config={config} onboarding={!config.configured} onClose={() => setSettings(false)} onSaved={async (value) => { applyConfig(value); setSettings(false); setGenerated(false); setStep(0); loadData() }} />}
  </div>
}
