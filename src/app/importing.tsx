import { useId, useState } from 'react'
import { describeImport, type ExportUser, type ImportPlan, usersInExport } from '../core/import.ts'
import { isDesktop } from '../vault/index.ts'
import type { VaultStore } from '../vault/store.ts'
import { pickExport, readExport } from '../vault/tauri.ts'
import { BusyButton } from '../lammy-kit/BusyButton.tsx'
import { Panel } from './Panel.tsx'

/**
 * Bringing in the bets from the web app. The person exports the web app's
 * database as one JSON file, by hand, and chooses that file here. It is read
 * on this machine and turned into files in the vault. Nothing is sent
 * anywhere.
 */

/** An export that has been chosen and read: the file, what it holds, and whose data to take. */
export interface ChosenExport {
  file: string
  exported: unknown
  users: ExportUser[]
  userId: string
}

/** Ask for the export file and read it. Null when the person backs out of the dialog. */
export async function chooseExport(): Promise<ChosenExport | null> {
  const path = await pickExport()
  if (path === null) return null
  let exported: unknown
  try {
    exported = JSON.parse(await readExport(path))
  } catch (failure) {
    if (failure instanceof SyntaxError) throw new Error('That file is not JSON. Choose the file the Firebase console exported.')
    throw failure
  }
  const users = usersInExport(exported)
  if (users.length === 0) throw new Error('That file has no bets, projects or pool lines in it. Export the whole database, or the users branch.')
  // The person with the most in it is offered first.
  const most = [...users].sort((a, b) => b.bets + b.projects + b.pool - (a.bets + a.projects + a.pool))[0]
  return { file: path.split(/[\\/]/).at(-1) ?? path, exported, users, userId: most.id }
}

function countsOf(user: ExportUser): string {
  const part = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`
  return `${part(user.bets, 'bet', 'bets')}, ${part(user.projects, 'project', 'projects')} and ${part(user.pool, 'pool line', 'pool lines')}`
}

/** What a chosen export holds, with a choice of person when it holds more than one. */
export function ChosenSummary({ chosen, onChange }: { chosen: ChosenExport; onChange: (next: ChosenExport) => void }) {
  const id = useId()
  const user = chosen.users.find((candidate) => candidate.id === chosen.userId) ?? chosen.users[0]
  return (
    <div className="stack">
      <p>
        <span className="path">{chosen.file}</span> has {countsOf(user)}.
      </p>
      {chosen.users.length > 1 && (
        <label className="field" htmlFor={id}>
          <span>Whose bets</span>
          <select id={id} value={chosen.userId} onChange={(event) => onChange({ ...chosen, userId: event.target.value })}>
            {chosen.users.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.id === '' ? 'The one in the file' : candidate.id} ({countsOf(candidate)})
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  )
}

/** What was brought in: how many of each, and anything that could not be read, by name. */
export function ImportReport({ plan, onClose }: { plan: ImportPlan; onClose: () => void }) {
  const id = useId()
  return (
    <Panel className="confirm" labelledBy={id} onClose={onClose}>
      <h2 id={id}>Brought in from the web app</h2>
      <div className="confirm-body stack">
        {describeImport(plan).map((line) => (
          <p key={line}>{line}</p>
        ))}
        {plan.unreadable.length > 0 && (
          <>
            <p>These could not be read and were left out:</p>
            <ul className="plain-list selectable">
              {plan.unreadable.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div className="actions">
        <button type="button" className="btn btn-primary" data-autofocus onClick={onClose}>
          Done
        </button>
      </div>
    </Panel>
  )
}

/** The whole of it inside an open vault: choose the file, say whose bets, bring them in, and read what happened. */
export function ImportDialog({ store, onClose }: { store: VaultStore; onClose: () => void }) {
  const id = useId()
  const [chosen, setChosen] = useState<ChosenExport | null>(null)
  const [plan, setPlan] = useState<ImportPlan | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  if (plan) return <ImportReport plan={plan} onClose={onClose} />

  const attempt = async (work: () => Promise<void>) => {
    setProblem(null)
    try {
      await work()
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : String(failure))
    }
  }

  return (
    <Panel className="confirm" labelledBy={id} onClose={onClose}>
      <h2 id={id}>Bring in the web app's bets</h2>
      <div className="confirm-body stack">
        {chosen ? (
          <ChosenSummary chosen={chosen} onChange={setChosen} />
        ) : (
          <p>In the Firebase console, open the Realtime Database and export it as JSON. Then choose that file here. It is read on this computer and goes nowhere else.</p>
        )}
        {!isDesktop && <p className="note">A browser tab cannot read the file. This works in the desktop program.</p>}
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
      </div>
      <div className="actions">
        <button type="button" className="btn" data-autofocus onClick={onClose}>
          Cancel
        </button>
        {chosen ? (
          <BusyButton variant="primary" busyLabel="Bringing in…" onClick={() => attempt(async () => setPlan(await store.importExport(chosen.exported, chosen.userId)))}>
            Bring them in
          </BusyButton>
        ) : (
          <BusyButton
            variant="primary"
            disabled={!isDesktop}
            busyLabel="Reading…"
            onClick={() =>
              attempt(async () => {
                const picked = await chooseExport()
                if (picked) setChosen(picked)
              })
            }
          >
            Choose the file
          </BusyButton>
        )}
      </div>
    </Panel>
  )
}
