/**
 * Pure array transforms used internally by data-service implementations to turn a CRUD call
 * into an optimistic read-modify-write. Backend-neutral: they operate on arrays, not storage.
 */

/** Order-independent structural equality for parsed-JSON values (no external dependency). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((v, i) => deepEqual(v, b[i]))
  }
  const ao = a as Record<string, unknown>
  const bo = b as Record<string, unknown>
  const ak = Object.keys(ao)
  const bk = Object.keys(bo)
  if (ak.length !== bk.length) return false
  return ak.every((k) => Object.prototype.hasOwnProperty.call(bo, k) && deepEqual(ao[k], bo[k]))
}

interface Identified {
  id: string
}

/** Append a brand-new entity. Always rebase-safe (a fresh unique id never clashes). */
export function appendOp<T>(entity: T): (current: T[]) => T[] {
  return (current) => [...current, entity]
}

/**
 * Create or update an entity by id. When `base` is given (an edit), the write conflicts if
 * the item is gone or has changed vs. the version the user edited from.
 */
export function upsertOp<T extends Identified>(
  next: T,
  base: T | null,
): (current: T[]) => T[] | null {
  return (current) => {
    if (base) {
      const now = current.find((x) => x.id === base.id)
      if (!now || !deepEqual(now, base)) return null
    }
    return [...current.filter((x) => x.id !== next.id), next]
  }
}

/**
 * Delete an entity by id. Already gone ⇒ success no-op; present but changed vs. `base`
 * ⇒ conflict (someone edited what you're deleting); otherwise remove it.
 */
export function removeOp<T extends Identified>(
  id: string,
  base: T,
): (current: T[]) => T[] | null {
  return (current) => {
    const now = current.find((x) => x.id === id)
    if (!now) return current
    if (!deepEqual(now, base)) return null
    return current.filter((x) => x.id !== id)
  }
}
