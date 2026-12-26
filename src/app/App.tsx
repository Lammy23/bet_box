import { useEffect, useState } from 'react'
import type { ImportPlan } from '../core/import.ts'
import { getSettings } from '../settings.ts'
import { themeOf } from '../theme.ts'
import { columnReady } from './column.ts'
import { Frame } from './Frame.tsx'
import { ImportReport, type ChosenExport } from './importing.tsx'
import { useArrowNav } from '../lammy-kit/arrow-nav.ts'
import { getSession, openAtStart, openVault, useSession } from './session.ts'
import { useSettings } from './SettingsPanel.tsx'
import { useDailyUpdateCheck } from './update.ts'
import { VaultScreen } from './VaultScreen.tsx'
import { Window } from './WindowBar.tsx'

/**
 * The whole program: the vault that is open, in its frame, or the choice of
 * a vault when none is.
 */
export function App() {
  const session = useSession()
  // An export of the web app's bets, chosen on the first screen, that goes into the vault opened next.
  const [waiting, setWaiting] = useState<ChosenExport | null>(null)
  const [report, setReport] = useState<ImportPlan | null>(null)
  const [started, setStarted] = useState(false)
  useArrowNav()
  useDailyUpdateCheck(useSettings().checkForUpdates)

  useEffect(() => {
    void openAtStart().finally(() => setStarted(true))
  }, [])

  // The window is kept hidden until the first screen is drawn, so it is never seen in another theme.
  useEffect(() => {
    if (started) void columnReady(themeOf(getSettings().theme).colors.ground)
  }, [started])

  const open = async (path: string) => {
    await openVault(path)
    const now = getSession()
    if (now.status !== 'open' || !waiting) return
    const chosen = waiting
    setWaiting(null)
    setReport(await now.store.importExport(chosen.exported, chosen.userId))
  }

  if (session.status === 'open') {
    return (
      <>
        <Frame store={session.store} />
        {report && <ImportReport plan={report} onClose={() => setReport(null)} />}
      </>
    )
  }

  // Until the vault that was open last time has been tried, there is nothing to choose between.
  if (!started || session.status === 'opening') {
    return (
      <Window>
        <main className="screen opening">
          <p className="soft">Opening…</p>
        </main>
      </Window>
    )
  }

  return (
    <Window>
      <VaultScreen error={session.error} waiting={waiting} onWaiting={setWaiting} onOpen={(path) => void open(path)} />
    </Window>
  )
}
