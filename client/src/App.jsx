import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { birthday, birthdaysFor, findMonthPhotos } from './calendar.js'
import './App.css'

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
const GROUPS = ['Familie', 'Weitere Familie', 'Sonstige']
const initialOptions = { year: new Date().getFullYear() + 1, format: 'A4', orientation: 'portrait', cover: true, count: 3 }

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

function CalendarPage({ month, options, people, photos, positions, cover = false }) {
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
      <PhotoGrid photos={photos} positions={positions} />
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

function PhotoGrid({ photos = [], positions = {} }) {
  return <div className={`photo-grid photo-count-${photos.length}`}>
    {photos.length ? photos.map((photo) => <img key={photo.id} src={`/api/assets/${encodeURIComponent(photo.id)}/original`} onError={(event) => { const fallback = `/api/assets/${encodeURIComponent(photo.id)}/thumbnail`; if (!event.currentTarget.src.endsWith(fallback)) event.currentTarget.src = fallback }} alt="" style={{ objectPosition: `${positions[photo.id]?.x ?? 50}% ${positions[photo.id]?.y ?? 50}%` }} />) : <div className="photo-placeholder">Platz für schöne Erinnerungen</div>}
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
    <div className="modal-heading"><div><span className="eyebrow">{onboarding ? 'WILLKOMMEN' : 'EINSTELLUNGEN'}</span><h2 id="settings-title">Mit Immich verbinden</h2></div>{!onboarding && <button className="icon-button" onClick={onClose} aria-label="Schließen">×</button>}</div>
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

function PeopleBoard({ people, groups, loading, saving, onAssign }) {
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
    {zone('pool', 'Zur Auswahl', loading ? 'Personen werden aus Immich geladen …' : people.length ? 'Keine Person passt zur Suche.' : 'Keine Personen mit Geburtstag gefunden.')}
    <div className="group-zones">{GROUPS.map((group) => zone(group, group, 'Hierher ziehen'))}</div>
  </div>
}

export default function App() {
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
  const [suggestions, setSuggestions] = useState(Array.from({ length: 12 }, () => []))
  const [selected, setSelected] = useState(Array.from({ length: 12 }, () => []))
  const [positions, setPositions] = useState({})
  const [editing, setEditing] = useState(null)

  async function loadData() {
    setLoadingLists(true)
    const report = (err) => setError(err.message)
    await Promise.all([
      api('/people').then(setPeople).catch(report),
      api('/albums').then(setAlbums).catch(report),
    ])
    setLoadingLists(false)
  }
  useEffect(() => {
    api('/config').then((value) => {
      applyConfig(value)
      if (value.configured) loadData()
    }).catch((err) => setError(err.message))
  }, [])
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('theme', theme) }, [theme])
  useEffect(() => { localStorage.setItem('calendarOptions', JSON.stringify(options)) }, [options])
  const family = useMemo(() => people.filter((person) => config?.groups?.[person.id] === 'Familie'), [people, config])
  const calendarPeople = useMemo(() => people.filter((person) => config?.groups?.[person.id]), [people, config])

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
  async function printCalendar() {
    setPrinting(true)
    await Promise.all([...document.querySelectorAll('.print-only img')].map((image) => image.decode().catch(() => {})))
    setPrinting(false)
    window.print()
  }
  async function generate() {
    setBusy(true); setError(''); setNotice('')
    try {
      const search = (personIds) => api('/assets/search', { method: 'POST', body: JSON.stringify({ personIds, albumIds: config.albumIds || [] }) })
      const results = []
      for (let m = 0; m < 12; m++) {
        results.push(await findMonthPhotos(calendarPeople, family, m, options.year, config.albumIds || [], search))
      }
      setSuggestions(results)
      setSelected(results.map((items) => items.slice(0, Number(options.count))))
      setPositions({})
      setMonth(0)
      setGenerated(true)
      setStep(3)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  function choosePhoto(index, photo) {
    setSelected((current) => current.map((items, m) => {
      if (m !== month || items.some((item, i) => item.id === photo.id && i !== index)) return items
      return items.map((item, i) => i === index ? photo : item)
    }))
    setEditing(null)
  }
  function shufflePhoto(index) {
    const choices = suggestions[month].filter((photo) => !selected[month].some((item) => item.id === photo.id))
    if (choices.length) choosePhoto(index, choices[Math.floor(Math.random() * choices.length)])
    else setNotice('Keine weiteren passenden Fotos für diesen Monat gefunden.')
  }
  const photos = selected[month] || []
  const selectedPhoto = editing === null ? null : photos[editing]
  const nav = ['Start', 'Personen & Alben', 'Kalender', 'Vorschau']

  return <div className="app">
    <header className="topbar no-print"><button className="brand" onClick={() => setStep(0)}><span className="brand-icon">✳</span><span>familien<span>kalender</span></span></button><div className="top-actions"><button className="icon-button" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label="Farbschema wechseln">{theme === 'light' ? '☾' : '☀'}</button><button className="secondary" onClick={() => setSettings(true)}>⚙ <span>Einstellungen</span></button></div></header>
    <main className="workspace no-print">
      <nav className="steps" aria-label="Kalender erstellen">{nav.map((label, index) => <button key={label} className={index === step ? 'active' : ''} disabled={index === 3 && !generated} onClick={() => setStep(index)}><span>{index + 1}</span>{label}</button>)}</nav>
      {error && <div className="alert" role="alert">{error}<button onClick={() => setError('')} aria-label="Meldung schließen">×</button></div>}
      {notice && <div className="notice" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Meldung schließen">×</button></div>}
      <AnimatePresence mode="wait"><motion.section key={step} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.18 }}>
        {step === 0 && <div className="hero"><span className="eyebrow">MOMENTE, DIE BLEIBEN</span><h1>Ein Jahr voller<br /><em>Erinnerungen.</em></h1><p>Gestalte einen persönlichen Kalender mit deinen Lieblingsmenschen und Fotos – direkt aus deiner Immich-Mediathek.</p><button className="primary large" onClick={() => setStep(1)}>Kalender gestalten <span>→</span></button><div className="hero-notes"><span>✦ Persönlich</span><span>◷ Für jedes Jahr</span><span>⌂ Selbst gehostet</span></div></div>}
        {step === 1 && <><div className="section-heading"><div><span className="eyebrow">SCHRITT 01</span><h1>Deine Menschen</h1><p>Ordne Personen einer Gruppe zu und wähle auf Wunsch Alben als Fotoquelle.</p></div></div>
          <PeopleBoard people={people} groups={config?.groups || {}} loading={loadingLists} saving={saving} onAssign={assignPerson} />
          <div className="card"><h2>Alben <span className="optional">optional</span></h2><p>Nur Fotos aus ausgewählten Alben verwenden. Ohne Auswahl werden alle passenden Fotos durchsucht.</p><div className="album-list">{albums.map((album) => <label className="album-option" key={album.id}><input type="checkbox" checked={(config?.albumIds || []).includes(album.id)} onChange={(event) => toggleAlbum(album.id, event.target.checked)} />{album.albumName}</label>)}{!albums.length && <span>{loadingLists ? 'Alben werden geladen …' : 'Keine Alben gefunden.'}</span>}</div></div><div className="bottom-actions"><button className="secondary" onClick={() => setStep(0)}>Zurück</button><button className="primary" onClick={() => setStep(2)}>Weiter zum Kalender →</button></div></>}
        {step === 2 && <><div className="section-heading"><div><span className="eyebrow">SCHRITT 02</span><h1>Dein Kalender</h1><p>Wähle das passende Format für deine Erinnerungen.</p></div></div><div className="card options-grid">
          <label>Kalenderjahr<input type="number" min="1900" max="9999" value={options.year} onChange={(event) => { setOptions({ ...options, year: Number(event.target.value) }); setGenerated(false) }} /></label>
          <label>Papierformat<select value={options.format} onChange={(event) => { setOptions({ ...options, format: event.target.value }); setGenerated(false) }}><option>A4</option><option>A5</option></select></label>
          <label>Ausrichtung<select value={options.orientation} onChange={(event) => { setOptions({ ...options, orientation: event.target.value }); setGenerated(false) }}><option value="portrait">Hochformat</option><option value="landscape">Querformat</option></select></label>
          <label>Fotos pro Monat<select value={options.count} onChange={(event) => { setOptions({ ...options, count: Number(event.target.value) }); setGenerated(false) }}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
          <label className="check-label"><input type="checkbox" checked={options.cover} onChange={(event) => { setOptions({ ...options, cover: event.target.checked }); setGenerated(false) }} /> Deckblatt hinzufügen</label></div><div className="bottom-actions"><button className="secondary" onClick={() => setStep(1)}>Zurück</button><button className="primary" disabled={busy || !Number.isInteger(options.year) || options.year < 1900 || options.year > 9999} onClick={generate}>{busy ? 'Fotos werden gesucht …' : 'Vorschau erstellen →'}</button></div></>}
        {step === 3 && <><div className="section-heading preview-heading"><div><span className="eyebrow">SCHRITT 03</span><h1>Deine Vorschau</h1><p>Gestalte jeden Monat und drucke anschließend deinen Kalender.</p></div><button className="primary" disabled={printing} onClick={printCalendar}>{printing ? 'Bilder werden geladen …' : '↓ Drucken / PDF speichern'}</button></div>
          <div className="preview-toolbar"><button className="secondary" onClick={() => { setMonth((month + 11) % 12); setEditing(null) }}>←</button><strong>{MONTHS[month]} {options.year}</strong><button className="secondary" onClick={() => { setMonth((month + 1) % 12); setEditing(null) }}>→</button></div>
          <div className={`preview-wrap ${options.format.toLowerCase()} ${options.orientation}`}><CalendarPage month={month} options={options} people={calendarPeople} photos={photos} positions={positions[month]} /></div>
          <div className="card"><h2>Fotos bearbeiten</h2><p>Wähle ein Foto aus, um den Bildausschnitt anzupassen oder es auszutauschen.</p><div className="photo-editor">{photos.map((photo, index) => <div className="edit-photo" key={photo.id}><button onClick={() => setEditing(index)} aria-label={`Foto ${index + 1} bearbeiten`}><img src={`/api/assets/${encodeURIComponent(photo.id)}/thumbnail`} alt="" /></button><button className="secondary" onClick={() => shufflePhoto(index)}>↻ Würfeln</button></div>)}{!photos.length && <p>Keine passenden Fotos gefunden. Prüfe Geburtstage und Album-Auswahl in Immich.</p>}</div>
            {selectedPhoto && <div className="edit-panel"><h3>Foto {editing + 1} anpassen</h3>{['x', 'y'].map((axis) => <label key={axis}>{axis === 'x' ? 'Horizontal' : 'Vertikal'}<input type="range" min="0" max="100" value={positions[month]?.[selectedPhoto.id]?.[axis] ?? 50} onChange={(event) => setPositions({ ...positions, [month]: { ...positions[month], [selectedPhoto.id]: { ...positions[month]?.[selectedPhoto.id], [axis]: Number(event.target.value) } } })} /></label>)}<p>Oder ein anderes Foto wählen:</p><div className="suggestions">{suggestions[month].map((photo) => <button key={photo.id} onClick={() => choosePhoto(editing, photo)} aria-label="Dieses Foto auswählen"><img src={`/api/assets/${encodeURIComponent(photo.id)}/thumbnail`} alt="" /></button>)}</div></div>}
          </div><div className="bottom-actions"><button className="secondary" onClick={() => setStep(2)}>Kalender ändern</button><span className="hint">Im Druckdialog „Als PDF speichern“ wählen. Kopf- und Fußzeilen deaktivieren.</span></div></>}
      </motion.section></AnimatePresence>
    </main>
    <div className="print-only"><style>{`@page { size: ${options.format} ${options.orientation}; margin: 0; } @media print { .calendar-page { width: ${options.format === 'A4' ? (options.orientation === 'portrait' ? 210 : 297) : (options.orientation === 'portrait' ? 148 : 210)}mm; height: ${options.format === 'A4' ? (options.orientation === 'portrait' ? 297 : 210) : (options.orientation === 'portrait' ? 210 : 148)}mm; } }`}</style>{options.cover && <CalendarPage cover month={0} options={options} people={calendarPeople} photos={selected.find((items) => items.length) || []} positions={positions[selected.findIndex((items) => items.length)]} />}{MONTHS.map((_, index) => <CalendarPage key={index} month={index} options={options} people={calendarPeople} photos={selected[index]} positions={positions[index]} />)}</div>
    {config && (!config.configured || settings) && <Settings config={config} onboarding={!config.configured} onClose={() => setSettings(false)} onSaved={async (value) => { applyConfig(value); setSettings(false); setGenerated(false); setStep(0); loadData() }} />}
  </div>
}
