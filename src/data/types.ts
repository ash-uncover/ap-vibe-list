import type { Bundle, Ingredient, Label, ShoppingList } from '../github/model'

/**
 * The persisted collections, keyed by entity kind. This map is the single place that ties a
 * kind name to its entity type; everything else is generic over it, so a new backend only has
 * to satisfy the `DataService` interface — never re-state the entity shapes.
 */
export interface Collections {
  ingredients: Ingredient
  labels: Label
  recipes: Bundle
  templates: Bundle
  lists: ShoppingList
}

export type EntityKind = keyof Collections

export const ENTITY_KINDS: EntityKind[] = [
  'ingredients',
  'labels',
  'recipes',
  'templates',
  'lists',
]

/** What a consumer sees for one collection: its items (null until first load), plus status. */
export interface CollectionState<T> {
  items: T[] | null
  loading: boolean
  error: string | null
}

/**
 * Thrown by a write that cannot be reconciled with the backend's current state (the user's
 * change clashes with a concurrent change to the same item, or the collection moved under a
 * batch write). Carries the freshly pulled latest items so the caller can display them.
 */
export class ConflictError extends Error {
  readonly latest: { items: unknown[] }
  constructor(latest: unknown[]) {
    super('This item changed in the repository since you loaded it.')
    this.name = 'ConflictError'
    this.latest = { items: latest }
  }
}

/**
 * The one abstraction all data access goes through. Components never talk to a backend
 * directly — they read through a cached, subscribable snapshot and write through the CRUD
 * methods below. Swapping storage (e.g. GitHub files → a REST API) means implementing this
 * interface and nothing else.
 *
 * Reads are cached and subscribable so React can bind them with `useSyncExternalStore`.
 * Writes are optimistic and throw `ConflictError` when they clash with a concurrent change.
 * `message` is a human-readable action label (used as the commit message by the GitHub
 * backend; other backends may ignore it).
 */
export interface DataService {
  /** Current cached snapshot for a kind (stable reference until it actually changes). */
  getSnapshot<K extends EntityKind>(kind: K): CollectionState<Collections[K]>
  /** Subscribe to snapshot changes for a kind; returns an unsubscribe function. */
  subscribe(kind: EntityKind, listener: () => void): () => void
  /** Ensure a kind is loaded; idempotent (no-op when fresh or a fetch is already in flight). */
  load(kind: EntityKind): Promise<void>
  /** Force a refetch of a kind regardless of freshness. */
  reload(kind: EntityKind): Promise<void>
  /** Check the backend version and invalidate/refresh cached kinds if it moved. */
  revalidate(): Promise<void>
  /**
   * Ensure every collection exists in the backend, creating any missing one as an empty list,
   * so a freshly-connected (empty) data repo is set up. No-op without write access.
   */
  initialize(canWrite: boolean): Promise<void>
  /**
   * Watch for changes made to the data by someone else (another device/session). The listener
   * fires after the service has refreshed its cache to the remote state, so the UI is already
   * up to date when it runs. Returns an unsubscribe. Backend-specific: the GitHub backend polls
   * the repo head; a realtime backend (e.g. websockets) could push instead — callers only see
   * "something changed remotely" and never the mechanism.
   */
  watchRemoteChanges(listener: () => void): () => void

  create<K extends EntityKind>(kind: K, entity: Collections[K], message: string): Promise<void>
  update<K extends EntityKind>(
    kind: K,
    next: Collections[K],
    base: Collections[K],
    message: string,
  ): Promise<void>
  /**
   * Update one entity by id with a transform that is **re-applied against the freshest data** on
   * a concurrent change, so edits to different fields merge instead of conflicting. Use this for
   * fields multiple users touch in parallel (e.g. a list's `bought` ticks). Throws `ConflictError`
   * only if the entity has been deleted.
   */
  updateWith<K extends EntityKind>(
    kind: K,
    id: string,
    change: (current: Collections[K]) => Collections[K],
    message: string,
  ): Promise<void>
  remove<K extends EntityKind>(
    kind: K,
    id: string,
    base: Collections[K],
    message: string,
  ): Promise<void>
  /** Replace a whole collection (reorder, bulk re-point, multi-create). `base` is the array
   *  the change was derived from; a concurrent change to the collection throws ConflictError. */
  replace<K extends EntityKind>(
    kind: K,
    next: Collections[K][],
    base: Collections[K][],
    message: string,
  ): Promise<void>
}
