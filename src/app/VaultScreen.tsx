import { useEffect, useState } from 'react'
import { forgetVault, isDesktop, knownVaults, vaultName } from '../vault/index.ts'
import { createVault, defaultVaultParent, pickFolder } from '../vault/tauri.ts'
import { BusyButton } from '../lammy-kit/BusyButton.tsx'
import { chooseExport, ChosenSummary, type ChosenExport } from './importing.tsx'

interface Props {
  /** Why the last vault could not be opened, if that is how we got here. */
  error: string | null
  /** An export of the web app's bets that is waiting for a vault to go into. */
  waiting: ChosenExport | null
  onWaiting: (chosen: ChosenExport | null) => void
  onOpen: (path: string) => void
}

/**
 * Shown when no vault is open. A vault is a folder of the person's choosing
 * that holds their bets, projects and pool as files. The vaults opened
 * before are listed first, so one is a key press away and need not be found
 * on disk again.
 */
export function VaultScreen({ error, waiting, onWaiting, onOpen }: Props) {
  const [name, setName] = useState('Bets')
  const [parent, setParent] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(error)
  const [known, setKnown] = useState(knownVaults)

  useEffect(() => {
    if (!isDesktop) return
    void defaultVaultParent().then(
      (path) => setParent((current) => current ?? path),
      () => {},
    )
  }, [])

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true)
    setProblem(null)
    try {
      await work()
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  const create = () =>
    attempt(async () => {
      if (!parent) throw new Error('Choose where to put the vault first.')
      onOpen(await createVault(parent, name))
    })
  const chooseParent = () =>
    attempt(async () => {
      const picked = await pickFolder('Where should the vault go?', parent ?? undefined)
      if (picked) setParent(picked)
    })
  const openExisting = () =>
    attempt(async () => {
      const picked = await pickFolder('Open a folder as a vault', parent ?? undefined)
      if (picked) onOpen(picked)
    })
  const bringIn = () =>
    attempt(async () => {
      const picked = await chooseExport()
      if (picked) onWaiting(picked)
    })

  return (
    <main className="screen first-run" data-arrow-nav>
      <header className="first-run-head">
        <h1 translate="no">I bet I could</h1>
        <p className="lede">Your bets are files in a folder you choose, called a vault. Put it wherever you keep things you want to hold on to.</p>
      </header>

      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}

      {known.length > 0 && (
        <section className="group" aria-labelledby="vaults-title">
          <h2 id="vaults-title">Your vaults</h2>
          <ul className="rows">
            {known.map((path, index) => (
              <li key={path}>
                <span className="row-text">
                  <b>{vaultName(path)}</b>
                  <span className="path soft" title={path}>
                    {path}
                  </span>
                </span>
                <button type="button" className={index === 0 ? 'btn btn-primary' : 'btn'} autoFocus={index === 0} disabled={busy} onClick={() => onOpen(path)}>
                  Open
                </button>
                <button
                  type="button"
                  className="btn btn-quiet"
                  title="Takes it off this list. The folder is not touched."
                  onClick={() => {
                    forgetVault(path)
                    setKnown(knownVaults())
                  }}
                >
                  Forget
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <form
        className="group"
        aria-labelledby="make-title"
        onSubmit={(event) => {
          event.preventDefault()
          void create()
        }}
      >
        <h2 id="make-title">Make a vault</h2>
        <label className="field">
          <span>Name</span>
          <input name="vault-name" autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} spellCheck={false} autoFocus={known.length === 0} />
        </label>
        <div className="field">
          <span>Where</span>
          <div className="field-row">
            <span className="path selectable">{parent ?? (isDesktop ? '…' : 'A browser tab has no folders')}</span>
            <BusyButton onClick={chooseParent} disabled={busy || !isDesktop}>
              Change
            </BusyButton>
          </div>
        </div>
        <div className="actions actions-start">
          <BusyButton type="submit" variant={known.length === 0 ? 'primary' : 'default'} busy={busy} busyLabel="Making…" disabled={!parent || name.trim() === ''} onClick={() => {}}>
            Make the vault
          </BusyButton>
        </div>
      </form>

      <section className="group" aria-labelledby="open-title">
        <h2 id="open-title">Open a folder as a vault</h2>
        <p className="soft">A vault you already have, or any folder. The folders for bets, projects and the pool are made when something is first written.</p>
        <div className="actions actions-start">
          <BusyButton onClick={openExisting} busyLabel="Opening…" disabled={busy || !isDesktop}>
            Open a folder
          </BusyButton>
        </div>
      </section>

      <section className="group" aria-labelledby="bring-title">
        <h2 id="bring-title">Bring in the web app's bets</h2>
        {waiting ? (
          <>
            <ChosenSummary chosen={waiting} onChange={onWaiting} />
            <p className="soft">They go into the vault you make or open next.</p>
            <div className="actions actions-start">
              <button type="button" className="btn" onClick={() => onWaiting(null)}>
                Leave them out
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="soft">Export the Realtime Database as JSON from the Firebase console, then choose that file. It is read on this computer and goes nowhere else.</p>
            <div className="actions actions-start">
              <BusyButton onClick={bringIn} busyLabel="Reading…" disabled={busy || !isDesktop}>
                Choose the file
              </BusyButton>
            </div>
          </>
        )}
      </section>
    </main>
  )
}
