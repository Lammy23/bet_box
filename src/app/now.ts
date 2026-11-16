import { useEffect, useState } from 'react'

/**
 * The present moment, told again every second while anything shows a clock.
 * Time is worked out from timestamps, so a tick that comes late changes
 * nothing but how soon the screen catches up.
 */
export function useNow(running = true): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (!running) return
    setNow(new Date())
    const timer = setInterval(() => setNow(new Date()), 1000)
    // A window that was hidden or asleep catches up the moment it is seen again.
    const onShow = () => {
      if (!document.hidden) setNow(new Date())
    }
    document.addEventListener('visibilitychange', onShow)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onShow)
    }
  }, [running])
  return now
}
