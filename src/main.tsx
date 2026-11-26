import './fonts.ts'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App.tsx'
import { actLikeADesktopApp } from './app/desktop.ts'
import './lammy-kit/theme.css'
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
