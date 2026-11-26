import type { KeyboardEvent, ReactNode } from 'react'
import { Dialog } from '../lammy-kit/ui/dialog.tsx'

/**
 * A panel over the window that takes the keyboard while it is open, on the
 * kit's Dialog, so that it stacks with the kit's own questions and lists.
 * Escape closes it, and the focus goes back to where it was. The control
 * marked `data-autofocus` has the focus when it opens. A field with a draft
 * of its own to drop marks itself `data-escape-draft` while it has one, and
 * Escape is then its to answer.
 */
export function Panel({
  className,
  label,
  labelledBy,
  onClose,
  onKey,
  children,
  light = false,
}: {
  className: string
  label?: string
  labelledBy?: string
  onClose: () => void
  /** The panel's own keys, wherever in it the keyboard is. */
  onKey?: (event: KeyboardEvent<HTMLDivElement>) => void
  children: ReactNode
  /** Whether a click on the dimmed window round the panel closes it. */
  light?: boolean
}) {
  return (
    // The screens behind stand down by themselves while a panel is open (see panelOpen), so keys are
    // left to travel on: J and K walk the panel, and F1 opens the list of keys over it.
    <Dialog initialFocus="[data-autofocus]" onDismiss={onClose} light={light} className={className} aria-label={label} aria-labelledby={labelledBy} onKeyDown={onKey}>
      {children}
    </Dialog>
  )
}
