import '../fonts.ts'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { actLikeADesktopApp } from '../app/desktop.ts'
import '../lammy-kit/theme.css'
import '../app/styles.css'
import '../app/screens.css'
import { getSettings, showSettingsOnPage } from '../settings.ts'
import { fontsOf, fontsReady } from '../theme.ts'
import { Pill } from './Pill.tsx'
import './pill.css'

// The pill's own page, in a window of its own. It takes the theme and the
// fonts from the settings kept on this machine, as the column does, and
// follows them when they change there.
showSettingsOnPage()
actLikeADesktopApp()

void fontsReady(fontsOf(getSettings().fonts)).then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Pill />
    </StrictMode>,
  )
})
