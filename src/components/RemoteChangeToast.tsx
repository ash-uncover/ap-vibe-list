import { useEffect, useState } from 'react'
import { useData } from '../data/DataServiceContext'

/**
 * Shows a brief notification when the data changes remotely (another device/session committed).
 * The data service has already refreshed the cache by the time the listener fires, so the UI is
 * current — this just tells the user it happened. Auto-dismisses; also dismissible.
 */
export function RemoteChangeToast() {
  const data = useData()
  const [visible, setVisible] = useState(false)

  useEffect(() => data.watchRemoteChanges(() => setVisible(true)), [data])

  useEffect(() => {
    if (!visible) return
    const t = setTimeout(() => setVisible(false), 6000)
    return () => clearTimeout(t)
  }, [visible])

  if (!visible) return null
  return (
    <div className="toast" role="status">
      <span>Data was updated elsewhere — refreshed.</span>
      <button
        className="toast__close"
        onClick={() => setVisible(false)}
        aria-label="Dismiss"
      >
        ✕
      </button>
    </div>
  )
}
