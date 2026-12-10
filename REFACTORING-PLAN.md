# Refactoring plan: less glue, same Angular

_Created 2026-12-09 · Follow-up of [ADR-0024](../documentation/decisions/0024-retain-angular-over-svelte.md) ·
Target conventions: [`.ai/rules/frontend-angular.md`](./.ai/rules/frontend-angular.md) §5_

## 1. Why

The Svelte 5 spike ([`../frontend-web-svelte/SPIKE-REPORT.md`](../frontend-web-svelte/SPIKE-REPORT.md))
needed 42 % fewer hand-written lines for `features/accounts` and 59 % fewer for the shared
components. ADR-0024 keeps Angular anyway. Much of the gap does not come from Angular itself but
from glue the app no longer needs on Angular 22:

| Source of extra code | Today | Angular 22 replacement |
| :--- | :--- | :--- |
| Promise bridging of `HttpClient` | 36 `firstValueFrom` calls (28 of them in pages, components and stores), `rxjs` imported in 27 files (17 of them pages, components or stores) | `httpResource` for reads, `Promise` API methods for writes |
| Hand-rolled race and staleness guards | `requestCounter`, `skipSwitchVersion`, `loading`/`errorMessage` signals in each page | `httpResource` cancels stale requests and exposes `isLoading()`/`error()` |
| Manual forms | one `signal()` per field plus `submitted`/`submitting` flags (`account-form-dialog`, `transaction-form-dialog`, …), `ReactiveFormsModule` in `family` | Signal forms: `form()`, schema validators, `[formField]`, `submit()` |
| `effect()` used to trigger loads | `effect(() => { …; void this.load…() })` in pages | a reactive resource key; `effect` only for real side effects |

All of these APIs are `@publicApi 22.0` in the installed packages (`@angular/common` and
`@angular/forms` 22.3.2). None is experimental.

## 2. Target shape (example: accounts portfolio)

```ts
// services/accounts-api.ts: reads return a request description; writes return Promises
listRequest(includeDeleted: boolean): HttpResourceRequest {
  return { url: `${this.baseUrl}/accounts`, params: includeDeleted ? { include_deleted: 'true' } : {} };
}
async createAccount(req: CreateAccountRequest): Promise<AccountResponse> {
  return firstValueFrom(this.http.post<AccountResponse>(`${this.baseUrl}/accounts`, req));
}

// pages/accounts-portfolio/accounts-portfolio.ts: no rxjs, no counters
protected readonly accounts = httpResource<ListAccountsResponse>(() => {
  const familyId = this.workspaceStore.activeFamilyId();
  this.workspaceStore.switchVersion(); // re-key on workspace switch
  return familyId && this.workspaceStore.canAccessAccounts()
    ? this.api.listRequest(this.includeDeleted())
    : undefined;
});
```

In templates, read `accounts.value()`, `accounts.isLoading()` and `accounts.error()`. Map the error
to an i18n key through the existing `ApiHttpError` / `isFamilyEvictionError` helpers. Change what
the code looks like, not what it does: RFC 9457 localization, `410 FAMILY_DELETED` eviction and the
`X-Family-Id` rules stay exactly as specified in rules §4.

## 3. Phases

Each phase is one PR, must pass `pnpm lint && pnpm test && pnpm build`, and keeps the existing specs
green. Specs change only where they asserted the internals being removed.

| # | Scope | Work | Done when |
| :- | :--- | :--- | :--- |
| 0 | ESLint | Add `no-restricted-imports` for `rxjs` in `src/app/**/{pages,components,stores}/**`. Start as **warn** so the remaining debt is listed. | The rule reports the current list of files |
| 1 | API services (`accounts-api`, `family-api`, `ledger-api`, `workspace-api`, `shared/services/*-lookup`) | Writes become `async` methods returning `Promise`. Reads gain request builders for `httpResource`. | No component calls `firstValueFrom` on a write |
| 2 | `features/accounts` | Portfolio and detail move to `httpResource` (the detail page's snapshot pagination keeps an explicit cursor signal). `account-form-dialog` and `delete-account-dialog` use signal forms and `await` the API. | No `rxjs` imports in `features/accounts/{pages,components}` |
| 3 | `features/family` | Same for `members-directory`, `workspace-overview`, `family-settings`, `create-family`, `invite-accept` and member dialogs. Replace `ReactiveFormsModule` with signal forms. | `ReactiveFormsModule` no longer imported |
| 4 | `features/ledger` | `transactions-feed` (cursor feed), `transaction-form-dialog`, `categories-dialog`, `delete-transaction-dialog`. Idempotency keys stay generated once per dialog open. | No `rxjs` imports in `features/ledger/{pages,components}` |
| 5 | `core/context/stores/workspace.ts` | Bootstrap `GET /profile/families` through `resource`/`httpResource`, keeping the active-family persistence and eviction semantics. | `stores/` free of `rxjs` |
| 6 | ESLint | Switch the phase 0 rule to **error**. | CI enforces rules §5 |

Out of scope: `core/http/interceptors/*` and the single-flight refresh in `core/auth/` stay on
RxJS, because `HttpInterceptorFn` is Observable-based by design.

## 4. Forward-looking items (new code only, no migration needed)

- **Charts:** keep the balance-history chart as hand-written SVG. For ADR-0018 Phase 1.2 (Sankey,
  treemap, waterfall, bullet), choose one framework-agnostic library, load it only in the analytics
  route, and check its weight and CSP behaviour in that PR. In the spike, LayerChart alone added
  about 120 KB gzip to a single route.
- **SDUI card host** (`shared/sdui/`): a typed `type → component` registry rendered with
  `NgComponentOutlet` and `inputs`, plus a fallback card for unknown types. See rules §5.
- **LLM text:** render it through interpolation, or through sanitized `[innerHTML]` for markdown.
  Never use `bypassSecurityTrust*`.
- **WebMCP forms** (`provideExperimentalWebMcpForms`) are experimental in v22. Watch them as a
  possible ADR-0018 integration point, but do not use them yet.

## 5. Measuring success

Re-measure after phase 4 with the same method as the spike (non-blank lines without specs; gzip -9
per JS file):

| Metric | Baseline (2026-12-09) | Target | Measured after phase 6 (2026-12-10) |
| :--- | ---: | :--- | ---: |
| `features/accounts` hand-written lines | 2 207 | ≤ 1 700 | 1 692 |
| Files importing `rxjs` in `pages/`, `components/`, `stores/` | 17 | 0 | 0 |
| `firstValueFrom` call sites in `pages/`, `components/`, `stores/` | 28 (of 36 in total) | 0 | 0 (19 in total, all in `services/`) |
| Total JS (gzip) | 208 KB | no regression (≤ 215 KB) | 214.9 KB (32 files) |

The JS total is within budget but 0.1 KB from the limit; `@angular/forms/signals` accounts for most of
the growth. Check it again before adding the next dependency.

Notes on what was done differently from §3:

- **Phase 5:** `GET /profile/families` is not an `httpResource`. Route guards `await`
  `loadFamilies()`, and turning a resource back into a `Promise` would add glue rather than remove
  it. `WorkspaceApi.listUserFamilies()` now returns a `Promise`, and the store keeps its single
  in-flight promise; it imports no `rxjs`.
- **API writes** return `firstValueFrom(...)` directly and are not `async`. An `async` wrapper adds a
  microtask that the existing specs' timing does not expect.
- **Paged reads:** a cursor page fetched by "Load more" is an imperative `Promise` read
  (`listSnapshots`, `listTransactions`). The first page is an `httpResource`.
- **Shared building blocks:**
  - `shared/stores/family-eviction.ts`: per-page 410 handling.
  - `shared/components/dialog-shell`: overlay, Escape and backdrop.
  - `shared/components/line-chart` and `shared/utils/chart-geometry.ts`.
  - `shared/utils/form-field.ts`.
  - The global `.fl-select` style.
- **Specs** that create an `httpResource` page use a `startRequests()` helper (`TestBed.tick()`
  plus one microtask) instead of `whenStable()`. `whenStable()` waits for the pending response.
