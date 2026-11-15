import { isTauri } from '@tauri-apps/api/core'

/** True inside the desktop program, false in an ordinary browser tab. */
export const isDesktop = isTauri()
