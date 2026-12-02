import { getFile, putFile } from '../github/contents'
import { getHeadSha } from '../github/repo'
import type { GitHubClient } from '../github/client'
import type { GitHubError } from '../github/types'
import { appendOp, deepEqual, removeOp, upsertOp } from './ops'
import {
  ConflictError,
  ENTITY_KINDS,
  type CollectionState,
  type Collections,
  type DataService,
  type EntityKind,
} from './types'

/** One JSON file per collection, at the data repo root. A REST backend would map to endpoints. */
const DATA_PATHS: Record<EntityKind, string> = {
  ingredients: 'ingredients.json',
  labels: 'labels.json',
  recipes: 'recipes.json',
  templates: 'templates.json',
  lists: 'lists.json',
}

interface Entry {
  state: CollectionState<unknown>
  sha: string | null
  atHead: string | null
}

type Apply = (current: unknown[]) => unknown[] | null

const INITIAL: CollectionState<unknown> = { items: null, loading: false, error: null }

/** How often `watchRemoteChanges` polls the repo head for changes made elsewhere. */
const POLL_INTERVAL_MS = 5000

/**
 * `DataService` backed by the GitHub Contents API. It is the single source of truth for the
 * app's collections: it owns the in-memory cache (what `RepoData` used to hold), revalidates
 * by the repo head commit, and performs optimistic read-modify-write with a git-style rebase.
 * Demo mode works unchanged — it is constructed with a `MockGitHubClient`.
 */
export class GithubDataService implements DataService {
  readonly #client: GitHubClient
  readonly #cache = new Map<EntityKind, Entry>()
  readonly #listeners = new Map<EntityKind, Set<() => void>>()
  readonly #inFlight = new Map<EntityKind, Promise<void>>()
  readonly #changeListeners = new Set<() => void>()
  #head: string | null = null
  #pollTimer: ReturnType<typeof setInterval> | null = null
  #checking = false

  constructor(client: GitHubClient) {
    this.#client = client
  }

  #entry(kind: EntityKind): Entry {
    let e = this.#cache.get(kind)
    if (!e) {
      e = { state: INITIAL, sha: null, atHead: null }
      this.#cache.set(kind, e)
    }
    return e
  }

  #setState(kind: EntityKind, patch: Partial<CollectionState<unknown>>): void {
    const e = this.#entry(kind)
    e.state = { ...e.state, ...patch }
    for (const l of this.#listeners.get(kind) ?? []) l()
  }

  getSnapshot<K extends EntityKind>(kind: K): CollectionState<Collections[K]> {
    return this.#entry(kind).state as CollectionState<Collections[K]>
  }

  subscribe(kind: EntityKind, listener: () => void): () => void {
    let set = this.#listeners.get(kind)
    if (!set) {
      set = new Set()
      this.#listeners.set(kind, set)
    }
    set.add(listener)
    return () => set.delete(listener)
  }

  /** GET the collection, update the cache, and notify. Throws on non-404 errors. */
  async #fetchFresh(kind: EntityKind): Promise<{ items: unknown[]; sha: string | null }> {
    const e = this.#entry(kind)
    try {
      const file = await getFile(this.#client, DATA_PATHS[kind])
      const parsed = JSON.parse(file.text) as unknown
      const items = Array.isArray(parsed) ? parsed : []
      e.sha = file.sha
      e.atHead = this.#head
      this.#setState(kind, { items, loading: false, error: null })
      return { items, sha: file.sha }
    } catch (err) {
      if ((err as GitHubError).status === 404) {
        e.sha = null
        e.atHead = this.#head
        this.#setState(kind, { items: [], loading: false, error: null })
        return { items: [], sha: null }
      }
      throw err
    }
  }

  async #fetch(kind: EntityKind): Promise<void> {
    this.#setState(kind, { loading: true, error: null })
    try {
      await this.#fetchFresh(kind)
    } catch (err) {
      this.#setState(kind, { loading: false, error: (err as GitHubError).message ?? 'Failed to load.' })
    }
  }

  #run(kind: EntityKind): Promise<void> {
    const existing = this.#inFlight.get(kind)
    if (existing) return existing
    const p = this.#fetch(kind).finally(() => this.#inFlight.delete(kind))
    this.#inFlight.set(kind, p)
    return p
  }

  load(kind: EntityKind): Promise<void> {
    const e = this.#entry(kind)
    if (e.state.items !== null && e.atHead === this.#head) return Promise.resolve()
    return this.#run(kind)
  }

  reload(kind: EntityKind): Promise<void> {
    return this.#run(kind)
  }

  /**
   * Fetch the repo head; if it moved, refresh the loaded collections to match. Returns whether
   * a *remote* change was applied — i.e. the head moved after it was first known (the initial
   * acquisition and our own writes are not remote changes). Guards against overlapping runs.
   */
  async #checkHead(): Promise<boolean> {
    if (this.#checking) return false
    this.#checking = true
    try {
      const head = await getHeadSha(this.#client)
      if (head === null || head === this.#head) return false
      const wasInitialized = this.#head !== null
      this.#head = head
      const loaded = [...this.#cache.entries()]
        .filter(([, e]) => e.state.items !== null)
        .map(([k]) => k)
      await Promise.all(loaded.map((k) => this.reload(k)))
      return wasInitialized
    } finally {
      this.#checking = false
    }
  }

  async revalidate(): Promise<void> {
    if (await this.#checkHead()) this.#notifyChange()
  }

  watchRemoteChanges(listener: () => void): () => void {
    this.#changeListeners.add(listener)
    if (this.#changeListeners.size === 1 && this.#pollTimer === null) {
      this.#pollTimer = setInterval(() => {
        void this.#checkHead().then((changed) => {
          if (changed) this.#notifyChange()
        })
      }, POLL_INTERVAL_MS)
    }
    return () => {
      this.#changeListeners.delete(listener)
      if (this.#changeListeners.size === 0 && this.#pollTimer !== null) {
        clearInterval(this.#pollTimer)
        this.#pollTimer = null
      }
    }
  }

  #notifyChange(): void {
    for (const l of this.#changeListeners) l()
  }

  async initialize(canWrite: boolean): Promise<void> {
    if (!canWrite) return
    // Create any collection whose file doesn't exist yet as an empty list, so a brand-new data
    // repo is set up on connect. Sequential to avoid racing the shared head/cache stamping.
    for (const kind of ENTITY_KINDS) {
      await this.load(kind)
      const e = this.#entry(kind)
      const missing = e.sha === null && Array.isArray(e.state.items) && e.state.items.length === 0
      if (!missing) continue
      try {
        await this.#commit(kind, (current) => current, `Initialize ${kind}`)
      } catch {
        // Read-only race, or a repo with no initial commit — leave it; reads still return empty.
      }
    }
  }

  /** Record a successful write: update `kind`, advance the head, re-stamp siblings as fresh. */
  #advance(kind: EntityKind, next: unknown[], contentSha: string, commitSha: string | null): void {
    const e = this.#entry(kind)
    e.sha = contentSha
    if (commitSha) this.#head = commitSha
    e.atHead = this.#head
    for (const [k, other] of this.#cache) if (k !== kind) other.atHead = this.#head
    this.#setState(kind, { items: next, loading: false, error: null })
  }

  /** Optimistic read-modify-write with git-style rebase (see the old commitJson). */
  async #commit(kind: EntityKind, apply: Apply, message: string): Promise<void> {
    const e = this.#entry(kind)
    if (e.state.items === null) await this.load(kind)
    let items = this.#entry(kind).state.items ?? []
    let sha = this.#entry(kind).sha
    for (let attempt = 0; attempt < 4; attempt++) {
      const next = apply(items)
      if (next === null) throw new ConflictError(items)
      const text = JSON.stringify(next, null, 2) + '\n'
      try {
        const { contentSha, commitSha } = await putFile(this.#client, DATA_PATHS[kind], text, sha, message)
        this.#advance(kind, next, contentSha, commitSha)
        return
      } catch (err) {
        if ((err as GitHubError).status !== 409) throw err
        const fresh = await this.#fetchFresh(kind) // pull latest, then re-apply (rebase)
        items = fresh.items
        sha = fresh.sha
      }
    }
    throw new ConflictError(items)
  }

  create<K extends EntityKind>(kind: K, entity: Collections[K], message: string): Promise<void> {
    return this.#commit(kind, appendOp(entity) as Apply, message)
  }

  update<K extends EntityKind>(
    kind: K,
    next: Collections[K],
    base: Collections[K],
    message: string,
  ): Promise<void> {
    return this.#commit(kind, upsertOp(next, base) as Apply, message)
  }

  updateWith<K extends EntityKind>(
    kind: K,
    id: string,
    change: (current: Collections[K]) => Collections[K],
    message: string,
  ): Promise<void> {
    // The transform is re-run inside #commit's rebase loop against freshly pulled data, so
    // concurrent edits to other fields of the same entity merge instead of conflicting.
    const apply: Apply = (items) => {
      const idx = items.findIndex((x) => (x as { id: string }).id === id)
      if (idx < 0) return null // entity gone → genuine conflict
      const next = items.slice()
      next[idx] = change(items[idx] as Collections[K])
      return next
    }
    return this.#commit(kind, apply, message)
  }

  remove<K extends EntityKind>(
    kind: K,
    id: string,
    base: Collections[K],
    message: string,
  ): Promise<void> {
    return this.#commit(kind, removeOp(id, base) as Apply, message)
  }

  replace<K extends EntityKind>(
    kind: K,
    next: Collections[K][],
    base: Collections[K][],
    message: string,
  ): Promise<void> {
    // Guard against a concurrent change: only overwrite if the collection still matches the
    // array the change was derived from (rebase re-checks this against freshly pulled data).
    const apply: Apply = (current) => (deepEqual(current, base) ? next : null)
    return this.#commit(kind, apply, message)
  }
}

export { DATA_PATHS, ENTITY_KINDS }
