import type { ComponentProps, ReactNode } from 'react'
import { Window as KitWindow, WindowBar as KitWindowBar, Wordmark as KitWordmark } from '../lammy-kit/WindowBar.tsx'
import { isDesktop } from '../vault/index.ts'

/** The program's name, in the brand's display face. */
export function Wordmark() {
  return <KitWordmark name="I bet I could" />
}

/** The kit's window bar, told whether the program is in its own window. */
export function WindowBar(props: Omit<ComponentProps<typeof KitWindowBar>, 'desktop'>) {
  return <KitWindowBar desktop={isDesktop} {...props} />
}

/** A screen that has the whole window: its bar, and under it the one part that scrolls. */
export function Window({ bar, children }: { bar?: ReactNode; children: ReactNode }) {
  return (
    <KitWindow desktop={isDesktop} bar={bar ?? <Wordmark />}>
      {children}
    </KitWindow>
  )
}
