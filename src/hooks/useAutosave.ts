import { useCallback, useRef } from 'react'

/**
 * Coalescing auto-saver. `useAutosave(persist)` returns a `save(value)` trigger that persists
 * immediately, but keeps **at most one write in flight**: calls made while a write is running
 * are collapsed into a single follow-up write carrying the latest value. This keeps rapid user
 * actions (ticking items, editing fields) from spawning a commit each or racing each other on
 * the one-file-per-collection backend, while still persisting every action promptly.
 *
 * `persist` should do the actual write and own its error handling — a rejection is swallowed
 * here (so a later save can still run) after the pending value, if any, is flushed.
 */
export function useAutosave<T>(persist: (value: T) => Promise<void>): (value: T) => void {
  const persistRef = useRef(persist)
  persistRef.current = persist

  const pending = useRef<{ value: T } | null>(null)
  const running = useRef(false)

  const run = useCallback(() => {
    if (running.current || !pending.current) return
    running.current = true
    const { value } = pending.current
    pending.current = null
    void persistRef.current(value).finally(() => {
      running.current = false
      run()
    })
  }, [])

  return useCallback(
    (value: T) => {
      pending.current = { value }
      run()
    },
    [run],
  )
}
