# CLAUDE.md

Guidance for Claude Code when working in a repository **forked from `ap-vibe-template`**.

If this repo still looks like the bare template, you are bootstrapping. Once it has been
forked into a real project, your job is to **build that project's features on top of the
template's scaffolding** — without breaking the four guarantees below.

## What this project is

A client-side **React + React Router** app, built with **Vite**, written in **TypeScript**,
deployed to **GitHub Pages**, that authenticates with a **GitHub PAT** and reads/writes its
data in a **user-selected GitHub repository** (chosen at login, separate from the app's own
repo). It started from `ap-vibe-template`.

## The four guarantees — do not break these

1. **Two repository identities, neither hardcoded.** The **app repo** (where this is deployed)
   is resolved **automatically** by `src/config.ts` — build-time `__APP_REPO__` (from
   `GITHUB_REPOSITORY` in the Action, or the git remote in dev), with a `*.github.io` runtime
   fallback. It drives hosting only: the router `basename`, Vite's `base`, and the localStorage
   namespace (`STORAGE_KEY`/`REPO_KEY`). The **data repo** (where the collections live) is
   **chosen by the user on the login screen** and remembered in localStorage; its GitHub API
   base is built at runtime via `apiBaseFor(owner, repo)`. Never hardcode an owner/repo for
   either — a repo copied from this template must work with zero edits, and any data repo must
   work by just entering it. The active data repo is switchable (and the PAT replaceable) at
   runtime from the **Settings** screen (`src/routes/Settings.tsx`, reached from the header);
   the saved repo list persists in `REPOS_KEY` and the active one in `REPO_KEY`.
2. **PAT auth with read/write awareness.** All GitHub access goes through the token the
   user provides, scoped to the chosen **data** repo. Features that write (commits, PRs, issues…)
   must be gated on detected **write** access (the probed repo's `permissions.push`) and disabled
   with an explanation when the token is read-only. Read features must keep working with a
   read-only token. `TOKEN_SCOPES` in `src/config.ts` defaults to `repo` (the data repo's
   visibility isn't known before a token exists; `repo` covers public + private). **Widen it
   only if your app does more than repo-contents access**, and never hardcode a scope list.
3. **Minimal dependencies.** Prefer native `fetch` and the existing `github/` helpers over
   new packages. Add a dependency only when it is clearly the right tool, and say why.
4. **Pages-safe routing.** The app is served under `/<repo>/`. Use the Router `basename`
   and build `base` derived from `REPO`; keep the `404.html` SPA fallback working. Never
   assume the app is served from the domain root.

## Architecture map

| Path             | Responsibility                                                        |
|------------------|-----------------------------------------------------------------------|
| `src/config.ts`  | Resolves the app `REPO` (hosting); `apiBaseFor`/`parseRepoRef`/keys for the data repo.|
| `src/main.tsx`   | Entry point; mounts Router with `basename={BASE_PATH}`.               |
| `src/App.tsx`    | Route table.                                                          |
| `src/auth/`      | PAT login, the saved data-repo list, `localStorage` persistence, write-access, context.|
| `src/data/`      | `DataService` abstraction (interface + GitHub impl) — all reads/writes.|
| `src/github/`    | GitHub transport: `client.ts` (`fetch` wrapper), Contents API, model.  |
| `src/routes/`    | Screens. Add new features here as routes.                             |

### Data access (`DataService`)

All reads and writes go through the **`DataService`** abstraction in `src/data/`, so the
storage backend can be swapped (e.g. a REST API) by providing one implementation:

- `src/data/types.ts` — the `Collections` kind→entity map, `EntityKind`, `ConflictError`, and
  the `DataService` interface: `list`-style reads via a cached, subscribable snapshot
  (`getSnapshot`/`subscribe`/`load`/`reload`/`revalidate`) plus `create`/`update`/`remove` and
  a batch `replace` (reorder, bulk re-point, multi-create). `message` is a human action label.
- `src/data/GithubDataService.ts` — the GitHub-backed implementation. It is the single source
  of truth: owns the in-memory cache (revalidated by the repo head commit) and does optimistic
  read-modify-write with a git-style rebase, over `src/github/{contents,repo,client}`. It maps
  each kind to a **root-level** `<kind>.json` in the **data repo** chosen at login (a dedicated
  data repo keeps its collections at the root — see `ash-uncover/data-list-shopping`). An empty
  repo just works: a missing file reads as an empty collection, and on connecting with write
  access the app creates any missing files as empty `[]` (`initialize`, called from `Layout`),
  so a brand-new data repo is set up. It also exposes `watchRemoteChanges(listener)`: the GitHub
  backend **polls the repo head every 5s** and, when it moved by someone else, refreshes the
  cache and fires the listener — a `RemoteChangeToast` in `Layout` shows a brief notice. This is
  the one abstraction to reimplement for a realtime backend (e.g. websockets); callers only see
  "something changed remotely". Demo mode is the same class built with a `MockGitHubClient`
  (whose mock tracks a head that advances on each write, so the poller works locally too).
- `src/data/DataServiceContext.tsx` — `DataServiceProvider` builds the service from the auth
  client; `useData()` returns it.
- `src/hooks/useCollection.ts` — binds a kind to React via `useSyncExternalStore`:
  `useCollection('lists')` returns `{ data, loading, error, reload, create, update, remove,
  replace }` (element type inferred from the kind). **Components never import from
  `src/github/` for data** — they go through `useCollection`/`useData`.

### Data model

Collections persist as JSON arrays at the root of the **data repo** (`<kind>.json`):
`ingredients`, `labels`,
`recipes`, `templates`, `lists`.

**Labels are first-class objects.** `labels.json` holds `Label { id, name }`, and each
ingredient references them by id (`Ingredient.labelIds: string[]`) — never by name. Renaming a
label edits only the `Label` object, so the new name shows everywhere automatically. Resolve
ids to names for display with `labelNames(ids, byId)` (`src/github/model.ts`). The
**Manage labels** screen (`src/routes/LabelsManage.tsx`, route `ingredients/labels`, reached via
a button on the Items page — not a main nav entry) lists labels with usage counts and supports
rename, delete (strips the id from every ingredient, then removes the label), and merge
(re-points ingredients to the target, then removes the source). New labels are created inline
while editing an ingredient and committed to `labels.json` on save.

**Label order is user-defined.** The `labels.json` array order *is* the order: the Manage
labels screen shows labels in that order (not alphabetical) with move up/down controls that
persist a reordered array. That order drives grouping in the shopping view.

**A list has two screens, both auto-saving.** *Editing* (`ListEdit`, `lists/:id/edit`) uses the
shared `ListBuilder` (`src/components/ListBuilder.tsx`) — three sections so the add controls stay
near the top however long the list grows: **Details** (name), **Add to the list** (the ingredient
search `IngredientSearch` + the recipe selector), and **In the list** (the chosen items
`SelectedItems`, attached recipes `RecipeGroups`, and the summed final-list preview). *Consumption*
(`ListShop`, `lists/:id`) is read-only shopping — tick / complete / reopen, items grouped by
label; it links to the editor via an **Edit list** button. **Delete** lives on the editor.

**Every list action auto-saves immediately** (there is no Review/Save step — deferring writes
caused sync issues). Both screens persist each change through a small coalescing
`useAutosave` (`src/hooks/useAutosave.ts`, one write in flight, bursts collapsed). Writes use
`DataService.updateWith(kind, id, change, msg)` — a transform **re-applied against the freshest
data on a `409` rebase** — so parallel edits merge instead of clobbering. `ListShop` shows a
**live, merged** view: the displayed ticks are the committed `bought` (kept fresh by the cache +
the 5s remote poll) overlaid with `pending` (this user's unconfirmed toggles); each toggle merges
onto the latest `bought`, a small effect prunes `pending` as the server catches up, and so two
people ticking in parallel never lose each other's items and see each other's within ~5s.
`ListEdit` merges name/items/recipes onto the freshest list while preserving its `bought`.
Creating a list (`ListAssemble`, `lists/new`) is the one explicit step: pick a name + starting
point (blank, a template, or a `?from=<id>` clone) → **Create list** → it is created and you land
in the live editor. The recipe/template and ingredient editors keep an explicit **Save**.

**Recipes are a persistent part of a list.** Attaching a recipe adds an `AttachedRecipe`
(snapshot of the recipe's items at attach time) to `ShoppingList.recipes`; creation keeps them
(it does **not** flatten to `recipes: []`), so the edit screen always shows the recipes used
with their ingredients listed below each. The effective shopping quantities are a plain **sum**:
per (ingredient, unit), `effectiveItems` (`src/github/model.ts`) adds up the user items and all
recipe items. Attaching a recipe just adds its ingredients on top — it does not reconcile
against what's already on the list (an earlier `max(user, Σrecipes)` was removed). Items ticked
as bought are only ever set on the shopping screen (`ListShop`); a new list starts with nothing
bought.

**Shopping view groups by label.** `ListShop` (consumption only) categorizes the checklist as
`label > ingredient` in collapsible sections, ordered by the user-defined label order; each
item goes under its primary label (the one earliest in that order among the labels it carries)
with an **Other** bucket (always last) for unlabeled items. Only labels that have items are
shown, and ingredients stay alphabetical within a group. It reads items/recipes straight from
the committed list and shows a live, merged ticked set (see the auto-save paragraph above). The
edit screen keeps a flat list.

The Items list (`IngredientsList`) flags any ingredient with **0 or more than 1 label** with a
warning icon, since those don't group cleanly in the shopping view (an unlabeled item lands in
"Other", a multi-labelled one groups under only its primary label).

**Creating items from a builder.** The catalog search (`IngredientSearch`, used standalone by
`ListBuilder` and inside `IngredientPicker` by `BundleEdit`) does not quick-create ingredients
inline — that gave a name but no labels or unit. Instead, when the typed name isn't in the
catalog it offers **Create “…” as a new item…**, which
routes to the full ingredient editor (`IngredientEdit`) via
`/ingredients/new?returnTo=<builderPath>&name=<typed>`. The editor seeds the name, lets the user
set labels and a unit, and on **Save** returns to `returnTo` with `?created=<newId>` (on **Cancel**,
`?created=` — empty). The caller reads that marker on return to attach the new item (when an id is
present) and strips the param. In-progress work survives the round trip differently per caller:
`ListEdit` is auto-saved, so it just re-seeds from the committed list and attaches the new id;
`BundleEdit` (explicit Save) snapshots `{name, items}` to a `draftBundleKey`
(`src/storage/drafts.ts`) before navigating and restores it only when `created` is present.


## Commands

```bash
npm install
npm run dev        # Vite dev server
npm run build      # production build (emits dist/ + 404.html fallback)
npm run preview    # preview the production build
npm run test:e2e   # Playwright UI tests (drive the app via demo mode)
```

Verify a change with `npm run build` before claiming it works; the build type-checks.

## Testing

UI behaviour is covered by **Playwright** end-to-end tests in `e2e/`, run with
`npm run test:e2e` (and in CI via `.github/workflows/e2e.yml` on every PR). They drive the
real app through its **demo mode** — a localStorage-backed mock of the GitHub Contents API
(`src/github/mockClient.ts`) — so no PAT or network is needed. `e2e/helpers.ts` enters demo
mode and seeds collections (`enterDemoWithData`) and reads them back (`readCollection`),
discovering the storage key at runtime so nothing hardcodes the owner/repo.

Tests seed **both** the current data shape and legacy/un-migrated shapes where the app must
stay resilient (e.g. ingredients with free-text `labels` and no `labels.json`, which the
Contents API still serves from the default branch before a migration lands).

**Keep tests in step with the app: whenever you add or change a user-facing capability, add
or update the `e2e/` spec that covers it in the same PR.**

## Working process

Work is driven by **GitHub issues** on `ash-uncover/ap-vibe-list` (public). The standing loop:

1. **Check open issues** (`gh issue list`, or the public REST API if `gh` isn't authed on
   github.com).
2. If there are any, **implement and test** the change — verify with `npm run build`
   (type-checks) and `npm run test:e2e`, adding/updating the `e2e/` spec for the new or
   changed capability.
3. **Open a pull request and close the issue** — branch off `main` (never commit directly
   to `main`), and reference the issue with `Closes #N` in the PR body so merging closes it.
4. **Update documentation** (this file and/or relevant docs) to reflect the change.
5. Then complete the current work.

## How to add a feature

1. Add a route under `src/routes/` and register it in `src/App.tsx`.
2. Do all data access through `useCollection(kind)` / the `DataService` (`src/data/`) — never
   call `api.github.com`, the `github/` client, or Contents helpers directly from components.
   If a screen needs a new collection, add it to the `Collections` map in `src/data/types.ts`.
3. For writes, check the auth context's write flag and disable the action when the token is
   read-only. Surface a clear reason, don't fail silently.
4. Keep repository identity flowing from the resolved `REPO` — if you need another
   owner/repo, that is a signal to extend `config.ts`, not to inline a string.

## Conventions

- **TypeScript strict**; no `any` — use generics, `unknown`, or explicit interfaces.
- **Functional components only**; hooks for state. No class components.
- Co-locate component styles; keep modules small and single-purpose.
- Model GitHub API responses with explicit interfaces in `src/github/`.
- Keep handlers/components thin; put API and business logic in `src/github/` or dedicated
  modules.

## Deployment

- Push to `main` triggers `.github/workflows/deploy.yml`, which builds and deploys to Pages.
- Pages **Source** must be set to **GitHub Actions** in repo settings (one-time).
- Do not commit `dist/`. The workflow produces and uploads it.

## What not to do

- Don't hardcode the owner/repo, the Pages URL, or `/<repo>/` paths outside `config.ts`.
- Don't bypass the auth layer or the `DataService` (`src/data/`) — components read/write only
  through `useCollection`/`useData`, never the `github/` client directly.
- Don't add state-management, UI, or data libraries without a concrete need.
- Don't switch the app to assume root-path hosting; it runs under a project subpath.
