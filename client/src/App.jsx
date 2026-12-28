import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { bavarianHolidays, birthday, birthdaysFor, calendarDate, coverFromMonths, eventsFor, EXTRA_PHOTOS, fillPagePhotos, findEventPhoto, findMonthPhotos, loadFamilyPhotos, movePhotoPosition, schoolBreakFor, searchPhotoPages } from './calendar.js'
import { api } from './api.js'
import { AuthGate, AccountDialog } from './Auth.jsx'
import './App.css'

const PHOTO_DRAG = 'application/x-calendar-photo'
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
const GROUPS = ['Familie', 'Weitere Familie', 'Freunde']
const initialOptions = { year: new Date().getFullYear() + 1, format: 'A4', orientation: 'portrait', cover: true, count: 3, layout: 'classic', color: 'sage', fontSize: 'normal', showPublicHolidays: false, showSchoolHolidays: false, includeAssumption: false, includeAugsburg: false }
const PHOTO_LAYOUTS = [['classic', 'Klassisch'], ['strip', 'Nebeneinander'], ['stack', 'Übereinander'], ['focus', 'Blickfang']]
const emptyPageDesigns = () => ({ cover: null, months: Array(12).fill(null) })
const pageDesignFor = (design, count) => design || { photoLayout: 'classic', decoration: 'none', photoCount: Number(count) }

function newEventId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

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

function PageDecoration({ type }) {
  if (type === 'none') return null
  const drawings = {
    christmas: <><path d="m24 3 1.4 3 3.3.4-2.4 2.3.6 3.3-2.9-1.6-2.9 1.6.6-3.3-2.4-2.3 3.3-.4L24 3ZM24 14l-8 9h3l-6 7h3l-5 7h26l-5-7h3l-6-7h3l-8-9ZM21 37v5h6v-5M18 42h12" /><path d="M18 30c4 2 8 2 12 0" /><circle cx="24" cy="21" r="1" fill="currentColor" stroke="none" /></>,
    carnival: <><path d="M8 22c5-5 10-6 16-2 6-4 11-3 16 2-1 10-7 14-16 9C15 36 9 32 8 22Z" /><path d="M12 25c2-2 5-2 7 0-2 2-5 2-7 0Zm17 0c2-2 5-2 7 0-2 2-5 2-7 0ZM24 20v11M10 13l-2-3m29 3 3-3M22 11V7M5 38l4-2m33 2-4-2" /><circle cx="16" cy="13" r="1" /><circle cx="34" cy="37" r="1" /></>,
    easter: <><path d="M31 13c-5 0-10 10-10 16a10 10 0 0 0 20 0c0-6-5-16-10-16ZM22 27c5 2 10 2 18 0M9 39c0-10 4-17 10-22m-8 17c-4-2-5-5-5-8 4 0 7 2 8 5m1-5c0-4 2-7 6-8 1 4-1 7-5 9" /><circle cx="9" cy="14" r="3" /><path d="M9 8v3m0 6v3m-6-6h3m6 0h3" /></>,
    wedding: <><circle cx="19" cy="26" r="9" /><circle cx="29" cy="26" r="9" /><path d="M9 11c3 0 5 2 6 5-4 0-6-2-6-5Zm30 0c-3 0-5 2-6 5 4 0 6-2 6-5ZM24 7v5m-4-3 4 3 4-3M7 39c5-3 8-3 12-2m22 2c-5-3-8-3-12-2" /></>,
  }
  return <svg className="page-decoration" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{drawings[type]}</svg>
}

function CalendarPage({ month, options, design, people, photos, positions, events = [], holidays, schoolPeriods, cover = false, onDropPhoto, editing, onSelectPhoto, onPositionChange }) {
  const pageWidth = options.format === 'A4' ? (options.orientation === 'portrait' ? 210 : 297) : (options.orientation === 'portrait' ? 148 : 210)
  const days = new Date(options.year, month + 1, 0).getDate()
  const firstDay = (new Date(options.year, month, 1).getDay() + 6) % 7
  const cells = Array.from({ length: Math.ceil((firstDay + days) / 7) * 7 }, (_, index) => {
    const day = index - firstDay + 1
    return day > 0 && day <= days ? day : null
  })
  const schoolLabelDays = new Map()
  if (schoolPeriods) for (const day of cells) {
    if (!day) continue
    const date = calendarDate(options.year, month, day)
    const schoolBreak = schoolBreakFor(date, schoolPeriods)
    if (schoolBreak && !schoolLabelDays.has(schoolBreak) && !holidays?.has(date) &&
        !birthdaysFor(people, month, day, options.year).length && !eventsFor(events, month, day, options.year).length) {
      schoolLabelDays.set(schoolBreak, day)
    }
  }

  return <article className={`calendar-page format-${options.format.toLowerCase()} orientation-${options.orientation} layout-${options.layout} color-${options.color} font-${options.fontSize} ${options.showPublicHolidays || options.showSchoolHolidays ? 'has-dates' : ''} ${cover ? 'cover-page' : ''}`} style={{ '--preview-page-padding': `${1000 / pageWidth}%` }}>
    {cover ? <>
      <div className={`cover-title ${design.decoration !== 'none' ? 'with-decoration' : ''}`}><PageDecoration type={design.decoration} /><span>UNSERE ERINNERUNGEN</span><h1>{options.year}</h1><p>Ein Jahr voller besonderer Momente</p></div>
      <PhotoGrid photos={photos} layout={design.photoLayout} positions={positions} onDropPhoto={onDropPhoto} editing={editing} onSelectPhoto={onSelectPhoto} onPositionChange={onPositionChange} />
    </> : <>
      <div className="page-heading"><div><span>UNSERE ERINNERUNGEN</span><h1>{MONTHS[month]}</h1></div><div className="page-info">{schoolPeriods && <span className="school-legend">Schulfrei</span>}<PageDecoration type={design.decoration} /><strong>{options.year}</strong></div></div>
      <PhotoGrid photos={photos} layout={design.photoLayout} positions={positions} onDropPhoto={onDropPhoto} editing={editing} onSelectPhoto={onSelectPhoto} onPositionChange={onPositionChange} />
      <div className="calendar-grid" style={{ '--weeks': cells.length / 7 }}>
        {WEEKDAYS.map((day) => <div className="weekday" key={day}>{day}</div>)}
        {cells.map((day, index) => {
          const date = day ? calendarDate(options.year, month, day) : ''
          const holiday = day ? holidays?.get(date) : null
          const schoolBreak = day && schoolPeriods ? schoolBreakFor(date, schoolPeriods) : null
          return <div className={`calendar-day ${index % 7 > 4 ? 'weekend' : ''} ${!day ? 'empty' : ''} ${schoolBreak ? 'school-break' : ''}`} key={index} title={schoolBreak ? `Schulfrei: ${schoolBreak.name}` : undefined} role={day ? 'group' : undefined} aria-label={day ? `${day}. ${MONTHS[month]}${schoolBreak ? `, schulfrei: ${schoolBreak.name}` : ''}` : undefined}>
          {day && <><span className="day-number">{day}</span><div className="birthdays">
            {birthdaysFor(people, month, day, options.year).map((person) => <div className="birthday" key={person.id}>
              <img src={`/api/people/${encodeURIComponent(person.id)}/thumbnail`} alt="" />
              <span>{person.name} ({options.year - birthday(person).year})</span>
            </div>)}
            {eventsFor(events, month, day, options.year).map((event) => <div className="calendar-event" key={event.id}>
              {event.photoId && <img src={`/api/assets/${encodeURIComponent(event.photoId)}/thumbnail`} alt="" />}
              <span>{event.title}</span>
            </div>)}
            {holiday && <div className="public-holiday" title={holiday.name}>{holiday.name}</div>}
            {schoolBreak && schoolLabelDays.get(schoolBreak) === day && <div className="school-break-label" title={schoolBreak.name}>{schoolBreak.name}</div>}
          </div></>}
        </div>})}
      </div>
    </>}
  </article>
}

function EventsEditor({ events, people, onChange }) {
  const empty = { title: '', date: '', annual: true, personIds: [] }
  const [form, setForm] = useState(empty)
  const [personSearch, setPersonSearch] = useState('')
  const personSearchRef = useRef(null)
  const term = personSearch.trim().toLocaleLowerCase('de')
  const peopleById = new Map(people.map((person) => [person.id, person]))
  const matches = term ? people.filter((person) => !form.personIds.includes(person.id) && person.name.toLocaleLowerCase('de').includes(term)) : []
  function resetForm(next = empty) {
    setForm(next)
    setPersonSearch('')
  }
  function addPerson(id) {
    if (form.personIds.length >= 100 || form.personIds.includes(id)) return
    setForm((current) => ({ ...current, personIds: [...current.personIds, id] }))
    setPersonSearch('')
    personSearchRef.current?.focus()
  }
  function removePerson(id) {
    setForm((current) => ({ ...current, personIds: current.personIds.filter((personId) => personId !== id) }))
    personSearchRef.current?.focus()
  }
  function submit(event) {
    event.preventDefault()
    const entry = { ...form, id: form.id || newEventId(), title: form.title.trim(), photoId: null }
    if (!entry.title) return
    onChange(form.id ? events.map((item) => item.id === form.id ? entry : item) : [...events, entry])
    resetForm()
  }
  return <section className="card events-editor">
    <h2>Weitere Ereignisse</h2>
    <p>Ergänze Geburtstage, Hochzeitstage oder andere besondere Tage. Für verknüpfte Personen wird ein gemeinsames Foto gesucht.</p>
    {events.length > 0 && <div className="event-list">{events.map((event) => <div className="event-row" key={event.id}>
      <div className="person-info"><strong>{event.title}</strong><small>{formatBirthDate(event.date)} · {event.annual ? 'jährlich' : 'einmalig'}{event.personIds.length ? ` · ${event.personIds.length} ${event.personIds.length === 1 ? 'Person' : 'Personen'}` : ''}</small></div>
      <button className="secondary" type="button" onClick={() => resetForm(event)}>Bearbeiten</button>
      <button className="secondary" type="button" onClick={() => { onChange(events.filter((item) => item.id !== event.id)); if (form.id === event.id) resetForm() }} aria-label={`${event.title} entfernen`}>Entfernen</button>
    </div>)}</div>}
    <form className="event-form" onSubmit={submit}>
      <label>Bezeichnung<input required maxLength={100} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="Zum Beispiel Hochzeitstag" /></label>
      <label>Datum<input required type="date" min="0001-01-01" max="9999-12-31" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} /></label>
      <label className="event-repeat"><input type="checkbox" checked={form.annual} onChange={(event) => setForm({ ...form, annual: event.target.checked })} /> Jährlich wiederholen</label>
      <fieldset><legend>Personen verknüpfen <span className="optional">optional</span></legend>
        <label className="event-person-search">Person suchen
          <input ref={personSearchRef} type="search" value={personSearch} onChange={(event) => setPersonSearch(event.target.value)} placeholder="Name eingeben …"
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                if (matches.length && form.personIds.length < 100) addPerson(matches[0].id)
              }
            }} />
        </label>
        {form.personIds.length > 0 && <ul className="event-person-badges" aria-label="Verknüpfte Personen">{form.personIds.map((id) => {
          const name = peopleById.get(id)?.name || `Nicht verfügbare Person (${id})`
          return <li key={id}><button type="button" className="event-person-badge" onClick={() => removePerson(id)} aria-label={`${name} entfernen`}><span>{name}</span><Icon name="close" /></button></li>
        })}</ul>}
        <p className="event-person-status" role="status">{!people.length ? 'Keine benannten Personen in Immich gefunden.' : form.personIds.length >= 100 ? 'Maximal 100 Personen können verknüpft werden.' : term ? (matches.length ? `${matches.length} ${matches.length === 1 ? 'Person gefunden' : 'Personen gefunden'}.` : 'Keine weiteren Personen gefunden.') : form.personIds.length ? `${form.personIds.length} ${form.personIds.length === 1 ? 'Person verknüpft' : 'Personen verknüpft'}.` : 'Noch keine Personen verknüpft.'}</p>
        {matches.length > 0 && form.personIds.length < 100 && <ul className="event-person-results" aria-label="Gefundene Personen">{matches.map((person) => <li key={person.id}><button type="button" onClick={() => addPerson(person.id)}><span>{person.name}</span><span className="event-person-add" aria-hidden="true">Hinzufügen</span></button></li>)}</ul>}
      </fieldset>
      <div className="actions"><button className="secondary" type="submit" disabled={!form.id && events.length >= 500}>{form.id ? 'Änderungen übernehmen' : 'Ereignis hinzufügen'}</button>{form.id && <button className="secondary" type="button" onClick={() => resetForm()}>Abbrechen</button>}</div>
    </form>
  </section>
}

function PhotoGrid({ photos = [], layout, positions = {}, onDropPhoto, editing, onSelectPhoto, onPositionChange }) {
  const [over, setOver] = useState(null)
  const drag = useRef(null)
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
  function startMove(event, photo, index) {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return
    const slot = event.currentTarget
    const image = slot.querySelector('img')
    const bounds = slot.getBoundingClientRect()
    drag.current = {
      pointerId: event.pointerId, photoId: photo.id, x: event.clientX, y: event.clientY,
      width: bounds.width, height: bounds.height, imageWidth: image.naturalWidth, imageHeight: image.naturalHeight,
      position: { x: positions[photo.id]?.x ?? 50, y: positions[photo.id]?.y ?? 50 },
      zoom: positions[photo.id]?.zoom ?? 1,
    }
    slot.focus({ preventScroll: true })
    slot.setPointerCapture(event.pointerId)
    onSelectPhoto(index)
  }
  function move(event) {
    const active = drag.current
    if (!active || active.pointerId !== event.pointerId) return
    const dx = event.clientX - active.x
    const dy = event.clientY - active.y
    if (Math.hypot(dx, dy) < 3) return
    onPositionChange(active.photoId, movePhotoPosition(active.position, dx, dy, active.width, active.height, active.imageWidth, active.imageHeight, active.zoom))
  }
  function endMove(event) {
    if (drag.current?.pointerId === event.pointerId) drag.current = null
  }
  function moveWithKeys(event, photo, index) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onSelectPhoto(index)
      return
    }
    const directions = { ArrowLeft: [5, 0], ArrowRight: [-5, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }
    const direction = directions[event.key]
    if (!direction) return
    event.preventDefault()
    onSelectPhoto(index)
    const current = { x: positions[photo.id]?.x ?? 50, y: positions[photo.id]?.y ?? 50 }
    onPositionChange(photo.id, { x: Math.max(0, Math.min(100, current.x + direction[0])), y: Math.max(0, Math.min(100, current.y + direction[1])) })
  }
  return <div className={`photo-grid photo-layout-${layout} photo-count-${photos.length} ${over === photos.length ? 'drop-over' : ''}`} {...droppable(photos.length)}>
    {photos.length ? photos.map((photo, index) => {
      const { x = 50, y = 50, zoom = 1 } = positions[photo.id] || {}
      return <div key={photo.id} className={`photo-slot ${over === index ? 'drop-over' : ''} ${onSelectPhoto ? 'photo-editable' : ''} ${editing === index ? 'photo-selected' : ''}`} {...droppable(index)} {...(onSelectPhoto ? {
      role: 'button', tabIndex: 0, 'aria-label': `Foto ${index + 1} auswählen und Bildausschnitt verschieben`, 'aria-pressed': editing === index,
      'aria-describedby': 'photo-move-help', draggable: false,
      onClick: () => onSelectPhoto(index),
      onPointerDown: (event) => startMove(event, photo, index), onPointerMove: move, onPointerUp: endMove, onPointerCancel: endMove,
      onLostPointerCapture: endMove, onKeyDown: (event) => moveWithKeys(event, photo, index),
    } : {})}><img src={`/api/assets/${encodeURIComponent(photo.id)}/thumbnail`} decoding="async" alt="" draggable={false} style={{
        width: `${zoom * 100}%`, height: `${zoom * 100}%`, left: `${(1 - zoom) * x}%`, top: `${(1 - zoom) * y}%`, objectPosition: `${x}% ${y}%`,
      }} /></div>
    }) : <div className="photo-placeholder">Platz für schöne Erinnerungen</div>}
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
    <div className="modal-heading"><div><span className="eyebrow">{onboarding ? 'Willkommen' : 'Einstellungen'}</span><h2 id="settings-title">Mit Immich verbinden</h2></div><button className="icon-button" onClick={onClose} aria-label="Schließen"><Icon name="close" /></button></div>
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
  return <AuthGate>{(session, signOut) => <CalendarApp session={session} signOut={signOut} />}</AuthGate>
}

function CalendarApp({ session, signOut }) {
  const reducedMotion = useReducedMotion()
  const [config, setConfig] = useState(null)
  const [people, setPeople] = useState([])
  const [eventPeople, setEventPeople] = useState([])
  const [albums, setAlbums] = useState([])
  const [step, setStep] = useState(0)
  const [settings, setSettings] = useState(false)
  const [setupDismissed, setSetupDismissed] = useState(false)
  const [account, setAccount] = useState(false)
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
  const [searchingFamily, setSearchingFamily] = useState(false)
  const [familyPages, setFamilyPages] = useState(0)
  const [generationStatus, setGenerationStatus] = useState({})
  const [generationError, setGenerationError] = useState('')
  const [installEvent, setInstallEvent] = useState(null)
  const configRef = useRef(null)
  const saveChain = useRef(Promise.resolve())
  const draftSaveChain = useRef(Promise.resolve())
  const draftSaveTimer = useRef(null)
  const generationController = useRef(null)
  const pendingSaves = useRef(0)
  const [printing, setPrinting] = useState(false)
  const [generated, setGenerated] = useState(false)
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'light')
  const [options, setOptions] = useState(() => {
    try { return { ...initialOptions, ...JSON.parse(localStorage.getItem('calendarOptions') || '{}') } } catch { return initialOptions }
  })
  const [schoolCalendar, setSchoolCalendar] = useState(null)
  const [schoolResult, setSchoolResult] = useState({ key: '', error: '' })
  const [schoolReload, setSchoolReload] = useState(0)
  const [loadedSchoolReload, setLoadedSchoolReload] = useState(0)
  const [month, setMonth] = useState(0)
  const emptyMonths = () => Array.from({ length: 12 }, () => [])
  const [suggestions, setSuggestions] = useState(emptyMonths)
  const [selected, setSelected] = useState(emptyMonths)
  const [positions, setPositions] = useState({})
  const [coverPhotos, setCoverPhotos] = useState({ selected: [], positions: {} })
  const [pageDesigns, setPageDesigns] = useState(emptyPageDesigns)
  const [editing, setEditing] = useState(null)
  const [events, setEvents] = useState([])
  useEffect(() => () => generationController.current?.abort(), [])
  const schoolRequestKey = `${options.year}:${schoolReload}`
  const schoolNeedsFetch = options.showSchoolHolidays && Number.isInteger(options.year) && options.year >= 1900 && options.year <= 9999 &&
    (schoolCalendar?.year !== options.year || loadedSchoolReload !== schoolReload)
  const schoolLoading = schoolNeedsFetch && schoolResult.key !== schoolRequestKey
  const schoolError = schoolResult.key === schoolRequestKey ? schoolResult.error : ''

  useEffect(() => {
    if (!schoolNeedsFetch) return undefined
    const controller = new AbortController()
    let cancelled = false
    api(`/school-holidays?year=${options.year}`, { signal: controller.signal }).then((calendar) => {
      if (!cancelled) {
        setLoadedSchoolReload(schoolReload)
        setSchoolCalendar(calendar)
        setSchoolResult({ key: schoolRequestKey, error: '' })
      }
    }).catch((err) => {
      if (!cancelled) setSchoolResult({ key: schoolRequestKey, error: err.message })
    })
    return () => { cancelled = true; controller.abort() }
  }, [schoolNeedsFetch, schoolRequestKey, options.year, schoolReload, schoolCalendar])

  function applyPeople(data) {
    setEventPeople(data.people)
    setPeople(data.people.filter((person) => person.birthDate))
    setSyncedAt(data.syncedAt)
    setPeopleSyncing(Boolean(data.syncing))
    setPeopleComplete(Boolean(data.complete))
  }
  async function loadData() {
    setLoadingLists(true)
    const report = (err) => setError(err.message)
    await Promise.all([
      api('/people?all=true').then(applyPeople).catch(report),
      api('/albums').then(setAlbums).catch(report),
    ])
    setLoadingLists(false)
  }
  async function syncPeople() {
    setPeopleSyncing(true)
    try { applyPeople(await api('/people/sync?all=true', { method: 'POST' })) } catch (err) { setPeopleSyncing(false); setError(err.message) }
  }
  // The server loads the remaining people from Immich in the background; pick them up as they arrive.
  useEffect(() => {
    if (!peopleSyncing) return undefined
    const timer = setInterval(() => { api('/people?all=true').then(applyPeople).catch(() => setPeopleSyncing(false)) }, 2500)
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
  const { year, showPublicHolidays, includeAssumption, includeAugsburg } = options
  const holidays = useMemo(() => new Map(
    (showPublicHolidays && Number.isInteger(year) && year >= 1900 && year <= 9999
      ? bavarianHolidays(year, { includeAssumption, includeAugsburg }) : []).map((holiday) => [holiday.date, holiday]),
  ), [year, showPublicHolidays, includeAssumption, includeAugsburg])
  const schoolPeriods = options.showSchoolHolidays && schoolCalendar?.year === options.year ? schoolCalendar.periods : null
  const schoolReady = !options.showSchoolHolidays || (Boolean(schoolPeriods) && !schoolLoading)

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
  function updatePhotoPosition(photoId, position) {
    if (month === -1) {
      setCoverPhotos((current) => ({ ...current, positions: { ...current.positions, [photoId]: { ...current.positions[photoId], ...position } } }))
    } else {
      setPositions((current) => ({ ...current, [month]: { ...current[month], [photoId]: { ...current[month]?.[photoId], ...position } } }))
    }
    touch()
  }
  function nudgePhoto(dx, dy) {
    if (!selectedPhoto) return
    const position = activePositions[selectedPhoto.id] || {}
    updatePhotoPosition(selectedPhoto.id, {
      x: Math.max(0, Math.min(100, (position.x ?? 50) - dx)),
      y: Math.max(0, Math.min(100, (position.y ?? 50) - dy)),
    })
  }
  function draftBody({ name, people: draftPeopleList, selected: draftSelected, suggestions: draftSuggestions, positions: draftPositions, events: draftEvents = events, cover: draftCover = coverPhotos }) {
    return JSON.stringify({
      name: name.trim() || `Kalender ${options.year}`,
      events: draftEvents,
      options: { year: options.year, format: options.format, orientation: options.orientation, cover: options.cover, count: Number(options.count), layout: options.layout, color: options.color, fontSize: options.fontSize, showPublicHolidays: options.showPublicHolidays, showSchoolHolidays: options.showSchoolHolidays, includeAssumption: options.includeAssumption, includeAugsburg: options.includeAugsburg },
      ...(options.showSchoolHolidays && schoolCalendar?.year === options.year ? { schoolCalendar } : {}),
      cover: { selected: draftCover.selected.map((photo) => photo.id), positions: draftCover.positions, ...(pageDesigns.cover && { design: pageDesigns.cover }) },
      people: draftPeopleList.map(({ id, name: personName, birthDate }) => ({ id, name: personName, birthDate: birthDate.slice(0, 10) })),
      months: draftSelected.map((items, index) => ({
        selected: items.map((photo) => photo.id),
        suggestions: draftSuggestions[index].map((photo) => photo.id),
        positions: draftPositions[index] || {},
        ...(pageDesigns.months[index] && { design: pageDesigns.months[index] }),
      })),
    })
  }
  async function storeDraft(body) {
    const operation = draftSaveChain.current.then(() => draftId
      ? api(`/drafts/${draftId}`, { method: 'PUT', body })
      : api('/drafts', { method: 'POST', body }))
    draftSaveChain.current = operation.catch(() => {})
    const saved = await operation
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
    const timer = setTimeout(() => { draftSaveTimer.current = null; saveDraft() }, 1200)
    draftSaveTimer.current = timer
    return () => { clearTimeout(timer); if (draftSaveTimer.current === timer) draftSaveTimer.current = null }
  }, [dirtyTick])
  async function openDraft(id) {
    setError(''); setNotice('')
    try {
      const draft = await api(`/drafts/${id}`)
      setOptions({ ...initialOptions, ...draft.options })
      setLoadedSchoolReload(schoolReload)
      setSchoolCalendar(draft.schoolCalendar || null)
      setSchoolResult({ key: '', error: '' })
      setDraftPeople(draft.people)
      setSelected(draft.months.map((entry) => entry.selected.map((photoId) => ({ id: photoId }))))
      setSuggestions(draft.months.map((entry) => entry.suggestions.map((photoId) => ({ id: photoId }))))
      setPositions(Object.fromEntries(draft.months.map((entry, index) => [index, entry.positions])))
      const cover = draft.cover || coverFromMonths(draft.months)
      setCoverPhotos({ selected: cover.selected.map((id) => ({ id })), positions: cover.positions })
      const legacyDesign = (entry) => entry.design || (entry.selected.length > draft.options.count
        ? { ...pageDesignFor(null, draft.options.count), photoCount: entry.selected.length } : null)
      setPageDesigns({ cover: legacyDesign(cover), months: draft.months.map(legacyDesign) })
      setEvents(draft.events || [])
      setDraftId(draft.id)
      setDraftName(draft.name)
      setDraftState('saved')
      setMonth(draft.options.cover ? -1 : 0)
      setEditing(null)
      setGenerated(true)
      setStep(3)
    } catch (err) { setError(err.message) }
  }
  function newCalendar() {
    setDraftId(null); setDraftName(''); setDraftPeople(null); setDraftState('')
    setSelected(emptyMonths()); setSuggestions(emptyMonths()); setPositions({})
    setCoverPhotos({ selected: [], positions: {} })
    setPageDesigns(emptyPageDesigns())
    setEvents([])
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
    if (!schoolReady) { setGenerationError('Für dieses Jahr fehlen die Ferientermine. Bitte lade sie erneut oder deaktiviere die Schulferien.'); return }
    clearTimeout(draftSaveTimer.current)
    draftSaveTimer.current = null
    setBusy(true); setError(''); setGenerationError(''); setNotice(''); setProgress(0); setFamilyPages(0); setGenerationStatus({})
    const controller = new AbortController()
    generationController.current = controller
    try {
      const albumIds = config.albumIds || []
      let loadingFamily = true
      setSearchingFamily(family.length > 0)
      const names = new Map(eventPeople.map((person) => [person.id, person.name]))
      const makeSearch = (key, scope) => async (personIds, extra = {}) => {
        let detail = scope
        try {
          return await searchPhotoPages(personIds, { albumIds, ...extra },
            (body) => api('/assets/search-page', { method: 'POST', body: JSON.stringify(body),
              signal: AbortSignal.any([controller.signal, AbortSignal.timeout(55000)]) }),
            () => { if (loadingFamily) setFamilyPages((count) => count + 1) },
            { signal: controller.signal, onStatus: (status) => {
              const people = status.personIds.map((id) => names.get(id) || 'unbekannte Person')
              const target = people.length ? `${people.slice(0, 3).join(', ')}${people.length > 3 ? ` und ${people.length - 3} weitere` : ''}` : 'ausgewählte Alben'
              detail = `${scope}${status.total > 1 ? ` (${status.index}/${status.total})` : ''}: ${target} · Seite ${status.page}`
              const retry = status.state === 'retry'
                ? `Anfrage fehlgeschlagen – Wiederholung ${status.nextAttempt}/3 (${status.nextSize} Fotos pro Seite)`
                : `Anfrage ${status.attempt}/3 · bis zu ${status.size} Fotos pro Seite`
              if (!controller.signal.aborted) setGenerationStatus((current) => ({ ...current, [key]: `${detail} · ${retry}` }))
            } })
        } catch (error) {
          if (controller.signal.aborted) throw error
          const message = error instanceof TypeError ? 'Die Verbindung zum Kalender-Server wurde unterbrochen.'
            : error.name === 'TimeoutError' ? 'Der Kalender-Server hat nicht rechtzeitig geantwortet.' : error.message
          const wrapped = new Error(`${detail}: ${message}`)
          wrapped.status = error.status
          throw wrapped
        }
      }
      const familyPhotos = await loadFamilyPhotos(family, makeSearch('family', 'Familienfotos'))
      controller.signal.throwIfAborted()
      loadingFamily = false
      setSearchingFamily(false)
      setGenerationStatus({})
      const results = Array.from({ length: 12 })
      const eventPhotos = new Map()
      let next = 0
      let done = 0
      const worker = async () => {
        while (next < 12) {
          const m = next++
          const key = `month-${m}`
          setGenerationStatus((current) => ({ ...current, [key]: `${MONTHS[m]}: Fotos werden zusammengestellt.` }))
          results[m] = await findMonthPhotos(liveCalendarPeople, family, m, options.year, albumIds, makeSearch(key, MONTHS[m]), familyPhotos)
          const monthEvents = events.filter((event) => {
            const date = birthday({ birthDate: event.date })
            return date && date.month === m && date.year <= options.year && (event.annual || date.year === options.year)
          })
          for (const event of monthEvents) {
            const photo = await findEventPhoto(event, makeSearch(key, `${MONTHS[m]} · ${event.title}`))
            if (photo) {
              eventPhotos.set(event.id, photo.id)
              results[m] = [photo, ...results[m].filter((item) => item.id !== photo.id)].slice(0, 80)
            }
          }
          setProgress(++done)
          setGenerationStatus((current) => { const updated = { ...current }; delete updated[key]; return updated })
        }
      }
      await Promise.all([worker(), worker(), worker()])
      controller.signal.throwIfAborted()
      const chosen = results.map((items, index) => items.slice(0, pageDesignFor(pageDesigns.months[index], options.count).photoCount))
      const initialCover = [...(chosen.find((items) => items.length) || [])]
      const nextCover = { selected: pageDesigns.cover ? fillPagePhotos(initialCover, results.flat(), pageDesigns.cover.photoCount) : initialCover, positions: {} }
      const nextEvents = events.map((event) => ({ ...event, photoId: eventPhotos.get(event.id) || null }))
      const missing = nextEvents.filter((event) => event.personIds.length && !event.photoId && birthday({ birthDate: event.date })?.year <= options.year && (event.annual || birthday({ birthDate: event.date })?.year === options.year))
      const unplaced = nextEvents.filter((event) => event.photoId && !chosen[birthday({ birthDate: event.date }).month].some((photo) => photo.id === event.photoId))
      const messages = []
      if (missing.length) messages.push(`Für ${missing.map((event) => `„${event.title}“`).join(', ')} wurde kein Foto mit allen verknüpften Personen gefunden.`)
      if (unplaced.length) messages.push(`Für ${unplaced.map((event) => `„${event.title}“`).join(', ')} ist kein Platz bei den Monatsfotos. Erhöhe die Anzahl der Fotos pro Monat oder tausche Fotos aus.`)
      if (messages.length) setNotice(messages.join(' '))
      setEvents(nextEvents)
      setDraftPeople(null)
      setSuggestions(results)
      setSelected(chosen)
      setPositions({})
      setCoverPhotos(nextCover)
      setMonth(options.cover ? -1 : 0)
      setEditing(null)
      setGenerated(true)
      setStep(3)
      try {
        await storeDraft(draftBody({ name: draftName, people: liveCalendarPeople, selected: chosen, suggestions: results, positions: {}, events: nextEvents, cover: nextCover }))
      } catch (err) { setError(`Der Entwurf konnte nicht gespeichert werden: ${err.message}`) }
    } catch (err) {
      const cancelled = controller.signal.aborted
      controller.abort()
      setGenerationError(cancelled ? 'Die Fotosuche wurde abgebrochen.' : `Die Vorschau konnte nicht erstellt werden: ${err.message}${err.status ? ` (Kalender-Server: HTTP ${err.status})` : ''}`)
    } finally { generationController.current = null; setBusy(false); setSearchingFamily(false); setGenerationStatus({}) }
  }
  function choosePhoto(index, photo) {
    const replace = (items) => items.some((item, i) => item.id === photo.id && i !== index) ? items : items.map((item, i) => i === index ? photo : item)
    if (month === -1) setCoverPhotos((current) => ({ ...current, selected: replace(current.selected) }))
    else setSelected((current) => current.map((items, m) => m === month ? replace(items) : items))
    setEditing(null)
    touch()
  }
  function addPhoto(photo) {
    if (photos.length >= activeDesign.photoCount) return setNotice('Die Seite ist voll. Ziehe das Foto auf das Bild, das ersetzt werden soll.')
    if (month === -1) setCoverPhotos((current) => ({ ...current, selected: current.selected.some((item) => item.id === photo.id) ? current.selected : [...current.selected, photo] }))
    else setSelected((current) => current.map((items, m) => m === month && !items.some((item) => item.id === photo.id) ? [...items, photo] : items))
    touch()
  }
  function dropPhoto(index, photoId) {
    const photo = photoPool.find((item) => item.id === photoId)
    if (!photo) return
    if (index < photos.length) choosePhoto(index, photo)
    else addPhoto(photo)
  }
  function pickCandidate(photo) {
    if (editing !== null && photos[editing]) choosePhoto(editing, photo)
    else addPhoto(photo)
  }
  function shufflePhoto(index) {
    const choices = photoPool.filter((photo) => !allPhotos.some((item) => item.id === photo.id))
    if (choices.length) choosePhoto(index, choices[Math.floor(Math.random() * choices.length)])
    else setNotice('Keine weiteren passenden Fotos für diesen Monat gefunden.')
  }
  const activeDesign = pageDesignFor(month === -1 ? pageDesigns.cover : pageDesigns.months[month], options.count)
  const allPhotos = month === -1 ? coverPhotos.selected : selected[month] || []
  const photos = allPhotos.slice(0, activeDesign.photoCount)
  const activePositions = month === -1 ? coverPhotos.positions : positions[month] || {}
  const photoPool = month === -1 ? [...new Map([...selected.flat(), ...suggestions.flat()].map((photo) => [photo.id, photo])).values()] : suggestions[month] || []
  const candidates = photoPool.filter((photo) => !allPhotos.some((item) => item.id === photo.id)).slice(0, EXTRA_PHOTOS)
  const selectedPhoto = editing === null ? null : photos[editing]
  const pages = options.cover ? [-1, ...MONTHS.map((_, index) => index)] : MONTHS.map((_, index) => index)
  const pageName = month === -1 ? 'Deckblatt' : MONTHS[month]
  function changePage(next) { setMonth(next); setEditing(null) }
  function changeDesign(key, value) { setOptions((current) => ({ ...current, [key]: value })); touch() }
  function changePageDesign(key, value) {
    const design = { ...activeDesign, [key]: value }
    setPageDesigns((current) => month === -1
      ? { ...current, cover: design }
      : { ...current, months: current.months.map((item, index) => index === month ? design : item) })
    if (key === 'photoCount') {
      const expanded = fillPagePhotos(allPhotos, photoPool, value)
      if (month === -1) setCoverPhotos((current) => ({ ...current, selected: expanded }))
      else setSelected((current) => current.map((items, index) => index === month ? expanded : items))
      if (editing !== null && editing >= value) setEditing(null)
    }
    touch()
  }
  const nav = ['Start', 'Personen & Alben', 'Kalender', 'Vorschau']

  return <div className="app">
    <header className="topbar no-print"><button className="brand" onClick={() => setStep(0)}><img className="brand-icon" src="/icon.svg" alt="" /><span>familien<span>kalender</span></span></button><div className="top-actions">{installEvent && <button className="secondary" onClick={installApp} aria-label="App installieren"><Icon name="download" /><span>App installieren</span></button>}<button className="icon-button" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label={theme === 'light' ? 'Dunkles Farbschema aktivieren' : 'Helles Farbschema aktivieren'}><Icon name={theme === 'light' ? 'moon' : 'sun'} /></button>{session.user.role === 'admin' && <button className="secondary" onClick={() => setSettings(true)} aria-label="Einstellungen"><Icon name="settings" /><span>Einstellungen</span></button>}<button className="secondary account-button" onClick={() => setAccount(true)} aria-label="Konto und Geräte verwalten"><svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="12" cy="8" r="3.5" /><path d="M5 20a7 7 0 0 1 14 0" /></svg><span>Konto</span></button></div></header>
    <main className="workspace no-print">
      <nav className="steps" aria-label="Kalender erstellen">{nav.map((label, index) => <button key={label} className={index === step ? 'active' : ''} aria-current={index === step ? 'step' : undefined} disabled={index === 3 && !generated} onClick={() => setStep(index)}><span>{index + 1}</span>{label}</button>)}</nav>
      {error && <div className="alert" role="alert">{error}<button onClick={() => setError('')} aria-label="Meldung schließen">×</button></div>}
      {notice && <div className="notice" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Meldung schließen">×</button></div>}
      {config && !config.configured && <div className="alert" role="alert">{session.user.role === 'admin' ? 'Die Immich-Verbindung ist noch nicht eingerichtet. Du kannst sie in den Einstellungen ergänzen.' : 'Die Immich-Verbindung ist noch nicht eingerichtet. Bitte wende dich an eine Administratorin oder einen Administrator.'}</div>}
      <AnimatePresence mode="wait"><motion.section key={step} initial={reducedMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={reducedMotion ? undefined : { opacity: 0, y: -8 }} transition={{ duration: reducedMotion ? 0 : 0.18 }}>
        {step === 0 && <><div className="hero"><div className="hero-copy"><span className="hero-label">Dein persönlicher Fotokalender</span><h1>Die schönsten Tage <span>im Blick.</span></h1><p>Gestalte einen Geburtstagskalender mit den Menschen und Erinnerungen, die dir wichtig sind – direkt aus deiner Immich-Mediathek.</p><button className="primary large" onClick={() => setStep(1)}>Kalender gestalten <Icon name="arrow" /></button><div className="hero-notes"><span>Für deine Lieblingsmenschen</span><span>Mit deinen eigenen Fotos</span></div></div><div className="hero-visual"><CalendarIllustration /></div></div>
          <div className="card drafts"><div className="drafts-heading"><h2>Entwürfe <span className="count">{drafts.length}</span></h2><button className="secondary" onClick={newCalendar}>+ Neuer Kalender</button></div>
            {drafts.length ? <div className="draft-list">{drafts.map((draft) => <div className={`draft-row ${draft.id === draftId ? 'active' : ''}`} key={draft.id}><div className="person-info"><strong>{draft.name}</strong><small>Kalender {draft.year} · zuletzt bearbeitet {formatDateTime(draft.updatedAt)}{draft.id === draftId ? ' · geöffnet' : ''}</small></div><button className="primary" onClick={() => openDraft(draft.id)}>Weiter bearbeiten</button><button className="secondary" onClick={() => deleteDraft(draft)} aria-label={`Entwurf ${draft.name} löschen`}>Löschen</button></div>)}</div> : <p>Noch keine Entwürfe. Jeder erstellte Kalender wird automatisch als Entwurf gespeichert und kann hier später weiterbearbeitet werden.</p>}
          </div></>}
        {step === 1 && <><div className="section-heading"><div><span className="eyebrow">Personen & Alben</span><h1>Deine Menschen</h1><p>Ordne Personen einer Gruppe zu und wähle auf Wunsch Alben als Fotoquelle.</p></div></div>
          <PeopleBoard people={people} groups={config?.groups || {}} loading={loadingLists} saving={saving} syncedAt={syncedAt} syncing={peopleSyncing} complete={peopleComplete} onSync={syncPeople} onAssign={assignPerson} />
          <AlbumPicker albums={albums} selectedIds={config?.albumIds || []} loading={loadingLists} onToggle={toggleAlbum} onClear={() => updateConfig({ albumIds: [] })} /><div className="bottom-actions"><button className="secondary" onClick={() => setStep(0)}>Zurück</button><button className="primary" onClick={() => setStep(2)}>Weiter zum Kalender <Icon name="arrow" /></button></div></>}
        {step === 2 && <><div className="section-heading"><div><span className="eyebrow">Kalender gestalten</span><h1>Dein Kalender</h1><p>Wähle das passende Format für deine Erinnerungen.</p></div></div><div className="card options-grid">
          <label>Kalenderjahr<input type="number" min="1900" max="9999" value={options.year} onChange={(event) => { setOptions({ ...options, year: Number(event.target.value) }); setSchoolResult({ key: '', error: '' }); setGenerated(false) }} /></label>
          <label>Papierformat<select value={options.format} onChange={(event) => { setOptions({ ...options, format: event.target.value }); setGenerated(false) }}><option>A4</option><option>A5</option></select></label>
          <label>Ausrichtung<select value={options.orientation} onChange={(event) => { setOptions({ ...options, orientation: event.target.value }); setGenerated(false) }}><option value="portrait">Hochformat</option><option value="landscape">Querformat</option></select></label>
          <label>Fotos pro Monat<select value={options.count} onChange={(event) => { setOptions({ ...options, count: Number(event.target.value) }); setGenerated(false) }}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
          <label className="check-label"><input type="checkbox" checked={options.cover} onChange={(event) => { setOptions({ ...options, cover: event.target.checked }); setGenerated(false) }} /> Deckblatt hinzufügen</label></div>
          <section className="card date-options">
            <h2>Feiertage & Schulferien</h2>
            <p>Ergänze auf Wunsch bayerische Feiertage und schulfreie Tage in Vorschau und Druck.</p>
            <label className="check-label"><input type="checkbox" checked={options.showPublicHolidays} onChange={(event) => { setOptions({ ...options, showPublicHolidays: event.target.checked }); setGenerated(false) }} /> Gesetzliche Feiertage in Bayern anzeigen</label>
            {options.showPublicHolidays && <fieldset className="regional-options"><legend>Zusätzlich für deinen Ort</legend>
              <label className="check-label"><input type="checkbox" checked={options.includeAssumption} onChange={(event) => { setOptions({ ...options, includeAssumption: event.target.checked }); setGenerated(false) }} /> Mariä Himmelfahrt (nur bestimmte Gemeinden)</label>
              <label className="check-label"><input type="checkbox" checked={options.includeAugsburg} onChange={(event) => { setOptions({ ...options, includeAugsburg: event.target.checked }); setGenerated(false) }} /> Augsburger Friedensfest (Stadt Augsburg)</label>
            </fieldset>}
            <label className="check-label"><input type="checkbox" checked={options.showSchoolHolidays} onChange={(event) => { setOptions({ ...options, showSchoolHolidays: event.target.checked }); setSchoolResult({ key: '', error: '' }); setGenerated(false) }} /> Bayerische Schulferien und unterrichtsfreie Tage anzeigen</label>
            {options.showSchoolHolidays && <div className="school-status" aria-live="polite">
              {schoolLoading ? <p>Ferientermine werden geladen …</p> : schoolError ? <p role="alert">{schoolError}{schoolPeriods && ' Die bisher geladenen Termine bleiben verfügbar.'}</p> : schoolPeriods ? <p>Ferientermine für {options.year} geladen und werden im Entwurf gespeichert.</p> : <p>Für dieses Jahr sind noch keine Ferientermine geladen.</p>}
              <button className="secondary" type="button" disabled={schoolLoading || !Number.isInteger(options.year) || options.year < 1900 || options.year > 9999} onClick={() => setSchoolReload((value) => value + 1)}><Icon name="refresh" /> Termine neu laden</button>
              <p className="hint">Quelle: <a href="https://www.km.bayern.de/ferientermine" target="_blank" rel="noreferrer">Bayerisches Kultusministerium</a>. Nur vollständig veröffentlichte Kalenderjahre sind verfügbar.</p>
            </div>}
          </section>
          <EventsEditor events={events} people={eventPeople} onChange={(next) => { setEvents(next); setGenerated(false); touch() }} />
          {generationError && <p className="generation-error" role="alert">{generationError}</p>}
          {busy && <div className="generation-progress" role="status"><strong>{searchingFamily ? `Familienfotos: ${familyPages} ${familyPages === 1 ? 'Fotoseite geladen' : 'Fotoseiten geladen'}` : `Monate vorbereitet: ${progress}/12`}</strong>
            <ul>{Object.entries(generationStatus).map(([key, text]) => <li key={key}>{text}</li>)}</ul></div>}
          <div className="bottom-actions"><button className="secondary" onClick={() => setStep(1)}>Zurück</button>{busy ? <button className="secondary" type="button" onClick={() => generationController.current?.abort()}>Fotosuche abbrechen</button> : <button className="primary" disabled={!schoolReady || !Number.isInteger(options.year) || options.year < 1900 || options.year > 9999} onClick={generate}>Vorschau erstellen <Icon name="arrow" /></button>}</div></>}
        {step === 3 && <><div className="section-heading preview-heading"><div><span className="eyebrow">Kalender prüfen</span><h1>Deine Vorschau</h1><p>Gestalte jeden Monat und drucke anschließend deinen Kalender.</p></div><button className="primary" disabled={printing} onClick={printCalendar}><Icon name="download" />{printing ? 'Bilder werden geladen …' : 'Drucken / PDF speichern'}</button></div>
          <div className="card draft-bar"><label>Entwurf<input value={draftName} maxLength={100} placeholder={`Kalender ${options.year}`} onChange={(event) => { setDraftName(event.target.value); touch() }} /></label><button className="secondary" disabled={draftState === 'saving'} onClick={saveDraft}><Icon name="save" />{draftState === 'saving' ? 'Speichert …' : 'Entwurf speichern'}</button><span className="hint">{draftId ? (draftState === 'saving' ? 'Änderungen werden gespeichert …' : 'Änderungen werden automatisch im Entwurf gespeichert.') : 'Noch nicht als Entwurf gespeichert.'}</span></div>
          <div className="card design-controls">
            <div><h2>Gestaltung</h2><p>Änderungen erscheinen direkt in der Vorschau und im Druck.</p></div>
            <label>Layout<select value={options.layout} onChange={(event) => changeDesign('layout', event.target.value)}><option value="classic">Ausgewogen</option><option value="photo">Foto im Mittelpunkt</option><option value="calendar">Mehr Platz für Termine</option></select></label>
            <label>Farbwelt<select value={options.color} onChange={(event) => changeDesign('color', event.target.value)}><option value="sage">Salbei</option><option value="ocean">Meerblau</option><option value="clay">Terrakotta</option></select></label>
            <label>Schriftgröße<select value={options.fontSize} onChange={(event) => changeDesign('fontSize', event.target.value)}><option value="normal">Normal</option><option value="large">Größer</option></select></label>
          </div>
          <div className="preview-toolbar"><button className="secondary" aria-label="Vorherige Seite" onClick={() => changePage(pages[(pages.indexOf(month) + pages.length - 1) % pages.length])}><Icon name="left" /></button><label className="page-selector">Seite<select aria-label="Kalenderseite" value={month} onChange={(event) => changePage(Number(event.target.value))}>{options.cover && <option value={-1}>Deckblatt</option>}{MONTHS.map((name, index) => <option key={name} value={index}>{name}</option>)}</select></label><button className="secondary" aria-label="Nächste Seite" onClick={() => changePage(pages[(pages.indexOf(month) + 1) % pages.length])}><Icon name="right" /></button></div>
          <section className="card page-design">
            <div className="page-design-heading"><div><h2>Seitenvorlage: {pageName}</h2><p>Diese Einstellungen gelten nur für diese Seite.</p></div>
              <label>Fotos auf dieser Seite<select value={activeDesign.photoCount} onChange={(event) => changePageDesign('photoCount', Number(event.target.value))}>{[1, 2, 3, 4].map((count) => <option key={count} value={count}>{count}</option>)}</select></label>
              <label>Gestaltungselement<select value={activeDesign.decoration} onChange={(event) => changePageDesign('decoration', event.target.value)}><option value="none">Keines</option><option value="christmas">Weihnachten</option><option value="carnival">Fasching</option><option value="easter">Ostern</option><option value="wedding">Hochzeitstag</option></select></label>
            </div>
            <div className="layout-choices" role="group" aria-label={`Fotoanordnung für ${pageName}`}>{PHOTO_LAYOUTS.map(([id, label]) => <button type="button" className="layout-choice" aria-pressed={activeDesign.photoLayout === id} onClick={() => changePageDesign('photoLayout', id)} key={id}><span className={`layout-swatch photo-layout-${id} photo-count-${activeDesign.photoCount}`} aria-hidden="true">{Array.from({ length: activeDesign.photoCount }, (_, index) => <span key={index} />)}</span><span>{label}</span></button>)}</div>
            <p className="page-design-hint">{activeDesign.photoCount === 1 ? 'Mit mehreren Fotos werden die unterschiedlichen Anordnungen sichtbar. ' : ''}{photos.length < activeDesign.photoCount ? `${photos.length} von ${activeDesign.photoCount} Fotos verfügbar. ` : ''}Ausgeblendete Fotos und ihre Ausschnitte bleiben erhalten.</p>
          </section>
          <p className="photo-move-help" id="photo-move-help">Foto im Kalender auswählen und verschieben. Mit der Tastatur: Foto auswählen und Pfeiltasten nutzen.</p>
          <div className={`preview-layout ${options.orientation}`}><div className={`preview-wrap ${options.format.toLowerCase()} ${options.orientation}`}><CalendarPage cover={month === -1} month={month === -1 ? 0 : month} options={options} design={activeDesign} people={calendarPeople} events={events} holidays={holidays} schoolPeriods={schoolPeriods} photos={photos} positions={activePositions} onDropPhoto={dropPhoto} editing={editing} onSelectPhoto={setEditing} onPositionChange={updatePhotoPosition} /></div>
            <div className="card candidates">{selectedPhoto && <div className="crop-controls"><h2>Foto {editing + 1} ausrichten</h2><p>Verschiebe das Foto direkt im Kalender oder nutze die Pfeile.</p><div className="crop-buttons" role="group" aria-label="Foto verschieben"><button className="secondary" onClick={() => nudgePhoto(-5, 0)} aria-label="Foto nach links verschieben"><Icon name="left" /></button><button className="secondary" onClick={() => nudgePhoto(0, -5)} aria-label="Foto nach oben verschieben"><span className="crop-up"><Icon name="right" /></span></button><button className="secondary" onClick={() => nudgePhoto(0, 5)} aria-label="Foto nach unten verschieben"><span className="crop-down"><Icon name="right" /></span></button><button className="secondary" onClick={() => nudgePhoto(5, 0)} aria-label="Foto nach rechts verschieben"><Icon name="right" /></button><button className="secondary" onClick={() => updatePhotoPosition(selectedPhoto.id, { x: 50, y: 50 })}>Zentrieren</button></div>
              <div className="zoom-control"><label htmlFor="photo-zoom">Vergrößerung</label><span aria-hidden="true">{Math.round((activePositions[selectedPhoto.id]?.zoom ?? 1) * 100)} %</span><input id="photo-zoom" type="range" min="1" max="3" step="0.1" value={activePositions[selectedPhoto.id]?.zoom ?? 1} aria-valuetext={`${Math.round((activePositions[selectedPhoto.id]?.zoom ?? 1) * 100)} Prozent`} onChange={(event) => updatePhotoPosition(selectedPhoto.id, { zoom: Number(event.target.value) })} /></div>
              <button className="secondary" onClick={() => updatePhotoPosition(selectedPhoto.id, { x: 50, y: 50, zoom: 1 })}>Ausschnitt zurücksetzen</button>
            </div>}<h2>Weitere Fotos für {pageName} <span className="count">{candidates.length}</span></h2><p>Ziehe ein Foto auf ein Bild im Kalender, um es zu ersetzen{photos.length < activeDesign.photoCount ? ' oder auf die Seite, um es hinzuzufügen' : ''}. Ein Klick ersetzt das ausgewählte Foto.</p>
              <div className="suggestions">{candidates.map((photo) => <div className="candidate" role="button" tabIndex={0} key={photo.id} draggable onDragStart={(event) => { event.dataTransfer.setData(PHOTO_DRAG, photo.id); event.dataTransfer.effectAllowed = 'copy' }} onClick={() => pickCandidate(photo)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pickCandidate(photo) } }} aria-label="Dieses Foto verwenden"><img src={`/api/assets/${encodeURIComponent(photo.id)}/thumbnail`} loading="lazy" draggable={false} alt="" /></div>)}{!candidates.length && <p>Keine weiteren Fotos für diesen Monat gefunden.</p>}</div></div></div>
          <div className="card"><h2>Fotos bearbeiten</h2><p>Wähle ein Foto aus, um den Bildausschnitt anzupassen oder es auszutauschen.</p><div className="photo-editor">{photos.map((photo, index) => <div className="edit-photo" key={photo.id}><button onClick={() => setEditing(index)} aria-label={`Foto ${index + 1} bearbeiten`} aria-pressed={editing === index}><img src={`/api/assets/${encodeURIComponent(photo.id)}/thumbnail`} alt="" /></button><button className="secondary" onClick={() => shufflePhoto(index)}><Icon name="refresh" /> Würfeln</button></div>)}{!photos.length && <p>Keine passenden Fotos gefunden. Prüfe Geburtstage, Familien-Zuordnung und Album-Auswahl.</p>}</div>
          </div><div className="bottom-actions"><button className="secondary" onClick={() => setStep(2)}>Kalender ändern</button><span className="hint">Im Druckdialog „Als PDF speichern“ wählen. Kopf- und Fußzeilen deaktivieren.</span></div></>}
      </motion.section></AnimatePresence>
    </main>
    <div className="print-only"><style>{`@page { size: ${options.format} ${options.orientation}; margin: 0; } @media print { .calendar-page { width: ${options.format === 'A4' ? (options.orientation === 'portrait' ? 210 : 297) : (options.orientation === 'portrait' ? 148 : 210)}mm; height: ${options.format === 'A4' ? (options.orientation === 'portrait' ? 297 : 210) : (options.orientation === 'portrait' ? 210 : 148)}mm; } }`}</style>{options.cover && <CalendarPage cover month={0} options={options} design={pageDesignFor(pageDesigns.cover, options.count)} people={calendarPeople} photos={coverPhotos.selected.slice(0, pageDesignFor(pageDesigns.cover, options.count).photoCount)} positions={coverPhotos.positions} />}{MONTHS.map((_, index) => <CalendarPage key={index} month={index} options={options} design={pageDesignFor(pageDesigns.months[index], options.count)} people={calendarPeople} events={events} holidays={holidays} schoolPeriods={schoolPeriods} photos={selected[index].slice(0, pageDesignFor(pageDesigns.months[index], options.count).photoCount)} positions={positions[index]} />)}</div>
    {session.user.role === 'admin' && config && ((!config.configured && !setupDismissed) || settings) && <Settings config={config} onboarding={!config.configured} onClose={() => { setSettings(false); setSetupDismissed(true) }} onSaved={async (value) => { applyConfig(value); setSettings(false); setGenerated(false); setStep(0); loadData() }} />}
    {account && <AccountDialog session={session} onClose={() => setAccount(false)} onSignOut={signOut} />}
  </div>
}
