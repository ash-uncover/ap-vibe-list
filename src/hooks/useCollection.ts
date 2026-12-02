import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { useData } from '../data/DataServiceContext'
import type { Collections, EntityKind } from '../data/types'

export interface CollectionHandle<K extends EntityKind> {
  data: Collections[K][] | null
  loading: boolean
  error: string | null
  reload: () => Promise<void>
  create: (entity: Collections[K], message: string) => Promise<void>
  update: (next: Collections[K], base: Collections[K], message: string) => Promise<void>
  updateWith: (
    id: string,
    change: (current: Collections[K]) => Collections[K],
    message: string,
  ) => Promise<void>
  remove: (id: string, base: Collections[K], message: string) => Promise<void>
  replace: (next: Collections[K][], base: Collections[K][], message: string) => Promise<void>
}

/**
 * Bind a collection from the app-wide `DataService` to React. Reads come from the service's
 * cached snapshot via `useSyncExternalStore` (shared across every screen, revalidated by the
 * service); writes are the CRUD methods. The collection is addressed by entity kind, so the
 * element type is inferred — `useCollection('lists')` is `ShoppingList`.
 */
export function useCollection<K extends EntityKind>(kind: K): CollectionHandle<K> {
  const service = useData()

  const state = useSyncExternalStore(
    useCallback((cb) => service.subscribe(kind, cb), [service, kind]),
    () => service.getSnapshot(kind),
  )

  useEffect(() => {
    service.load(kind)
  }, [service, kind])

  return {
    data: state.items,
    loading: state.loading,
    error: state.error,
    reload: useCallback(() => service.reload(kind), [service, kind]),
    create: useCallback((entity, message) => service.create(kind, entity, message), [service, kind]),
    update: useCallback(
      (next, base, message) => service.update(kind, next, base, message),
      [service, kind],
    ),
    updateWith: useCallback(
      (id, change, message) => service.updateWith(kind, id, change, message),
      [service, kind],
    ),
    remove: useCallback(
      (id, base, message) => service.remove(kind, id, base, message),
      [service, kind],
    ),
    replace: useCallback(
      (next, base, message) => service.replace(kind, next, base, message),
      [service, kind],
    ),
  }
}
