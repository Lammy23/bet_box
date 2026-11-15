// Every face a font theme can ask for ships here, in the program. A face is only read from disk once something is set in it.
import '@fontsource/bebas-neue/latin-400.css'
import '@fontsource/bebas-neue/latin-ext-400.css'
import '@fontsource-variable/inter/index.css'
import '@fontsource-variable/jetbrains-mono/index.css'
import '@fontsource-variable/literata/index.css'
import '@fontsource-variable/montserrat/index.css'
import '@fontsource-variable/space-grotesk/index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App.tsx'
import { actLikeADesktopApp } from './app/desktop.ts'
import './app/styles.css'
import './app/frame.css'
import './app/screens.css'
import './app/pages.css'
import { showZoom } from './app/zoom.ts'
import { getSettings, showSettingsOnPage } from './settings.ts'
import { fontsOf, fontsReady } from './theme.ts'

// Both before the first screen is drawn: the theme, so the program never
// shows in another one for a moment, and the platform, so the window's bar
// is laid out for it from the start.
showSettingsOnPage()
showZoom()
actLikeADesktopApp()

// The first screen waits for its faces, so no name is drawn in a fallback
// face and then redrawn. Until then the window shows the theme's ground.
void fontsReady(fontsOf(getSettings().fonts)).then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
