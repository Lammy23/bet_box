import { isTyping as kitIsTyping } from '../lammy-kit/arrow-nav.ts'

/** A panel over the window takes the keyboard from the screen behind it. */
export function panelOpen(): boolean {
  return document.querySelector('[data-modal-content]') !== null
}

/** The scratchpad is contenteditable; the kit handles resting form fields. */
export function isTyping(target: EventTarget | null): boolean {
  return (target instanceof HTMLElement && target.isContentEditable) || kitIsTyping(target)
}
