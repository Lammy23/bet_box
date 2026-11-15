import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { BusyButton } from './BusyButton.tsx'

/**
 * A panel over the window that takes the keyboard while it is open. Escape
 * closes it, and the focus goes back to where it was. No key acts on the
 * screen behind it.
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
  onKey?: (event: KeyboardEvent<HTMLDialogElement>) => void
  children: ReactNode
  /** Whether a click on the dimmed window round the panel closes it. */
  light?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // Where the keyboard was before the panel was drawn, noted before anything inside the panel can take the focus.
  const [before] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null))

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) {
      dialog.showModal()
      // Opening a dialog puts the focus on its first control. The one marked to have it gets it.
      dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    }
    return () => {
      dialog?.close()
      // Back to where the keyboard was, if that is still there.
      if (before?.isConnected) before.focus()
    }
  }, [])

  return (
    <dialog
      ref={ref}
      className={`panel-over ${className}`}
      aria-label={label}
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (light && event.target === ref.current) onClose()
      }}
      onKeyDown={(event) => {
        // The screens behind stand down by themselves while a panel is open (they look for an open dialog), so
        // the key is left to travel on: J and K walk the panel, and F1 opens the list of keys over it.
        onKey?.(event)
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault()
          onClose()
        }
      }}
    >
      {children}
    </dialog>
  )
}

interface Props {
  title: string
  children?: ReactNode
  /** The words on the button that does it, such as "Give up". */
  action: string
  busyLabel?: string
  /** Whether what it does cannot be taken back. The button is then drawn as a warning. */
  danger?: boolean
  onConfirm: () => void | Promise<void>
  onCancel: () => void
}

/**
 * Asks before something that ends a bet or cannot be taken back. Cancel has
 * the focus, so Enter pressed out of habit does nothing. Escape cancels.
 */
export function Confirm({ title, children, action, busyLabel, danger = false, onConfirm, onCancel }: Props) {
  const id = useId()
  const [error, setError] = useState<string | null>(null)

  return (
    <Panel className="confirm" labelledBy={id} onClose={onCancel}>
      <h2 id={id}>{title}</h2>
      {children && <div className="confirm-body">{children}</div>}
      {error && (
        <p className="problem" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="button" className="btn" data-autofocus onClick={onCancel}>
          Cancel
        </button>
        <BusyButton
          className={danger ? 'btn btn-danger' : 'btn btn-primary'}
          busyLabel={busyLabel}
          onClick={async () => {
            setError(null)
            try {
              await onConfirm()
            } catch (failure) {
              setError(failure instanceof Error ? failure.message : String(failure))
            }
          }}
        >
          {action}
        </BusyButton>
      </div>
    </Panel>
  )
}
