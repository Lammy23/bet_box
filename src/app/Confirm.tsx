import type { ComponentProps } from 'react'
import { Confirm as KitConfirm } from '../lammy-kit/Confirm.tsx'

/**
 * The kit's question, as this program asks it: drawn as a warning only where
 * `danger` says so, and a click outside it does not answer it. Cancel has the
 * focus, and Escape cancels.
 */
export function Confirm({ danger = false, light = false, ...props }: ComponentProps<typeof KitConfirm>) {
  return <KitConfirm danger={danger} light={light} {...props} />
}
