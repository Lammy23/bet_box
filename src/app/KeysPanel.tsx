import { useId } from 'react'
import { Panel } from './Confirm.tsx'
import { GLOBAL_KEYS, getSettings, globalKeys } from '../settings.ts'
import { type KeySection, type Place, sectionsFor } from './key-list.ts'

/** The keys that work from any program, as they are set now: each can be changed or switched off in Settings. */
function asSetNow(section: KeySection): KeySection {
  if (section.place !== 'global') return section
  const chords = globalKeys(getSettings())
  return {
    ...section,
    rows: section.rows.map((row, index) => {
      const chord = chords[GLOBAL_KEYS[index].id]
      return chord === null ? { keys: ['Off'], does: `${row.does}. Switched off in Settings, under Keys` } : { ...row, keys: [chord] }
    }),
  }
}

/**
 * Every key, listed in one place that opens from anywhere with F1. The keys
 * of the place you are in come first. Single keys act only while you are
 * not typing in a field.
 */
export function KeysPanel({ places, onClose }: { places: readonly Place[]; onClose: () => void }) {
  const id = useId()
  const sections = sectionsFor(places).map(asSetNow)
  return (
    <Panel className="sheet keys" labelledBy={id} onClose={onClose} light>
      <div className="sheet-body" tabIndex={0} data-autofocus>
        <h2 id={id}>Every key</h2>
        {sections.map((section, index) => (
          <section key={section.place} className="group">
            <h3>
              {section.title}
              {index < places.length && <span className="soft"> (where you are)</span>}
            </h3>
            <dl className="keys-list">
              {section.rows.map((row) => (
                <div key={row.does}>
                  <dt>
                    {row.keys.map((key) => (
                      <kbd key={key}>{key}</kbd>
                    ))}
                  </dt>
                  <dd>{row.does}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        <p className="soft">A single key acts only while you are not typing in a field.</p>
      </div>
      <div className="actions sheet-actions">
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      </div>
    </Panel>
  )
}
