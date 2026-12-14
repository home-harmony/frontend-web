# Frontend (Angular) Rules

> Applies to all TypeScript and HTML files in `frontend-web/` (`src/app/{core,shared,features}`).

---

## 1. Progressive Bounded-Context Slices & Dependency DAG (`ADR-0022`)

- **Strict One-Way Import DAG** (enforced by `eslint.config.js`):
  `features/<bounded-context>` $\rightarrow$ `shared` $\rightarrow$ `core` $\rightarrow$ `libs/ui`.
  - `libs/ui/`: Owned `@spartan-ng/helm/*` primitives generated via `@spartan-ng/cli` (zero `src/app/` imports; keep untouched in Spartan's single-file format).
  - `src/app/core/`: App-wide infrastructure singletons only (`auth`, `config`, `context`, `errors`, `http`, `i18n`, `theme`). Never place feature-specific DTOs or API clients in `core/` (only cross-workspace `GET /profile/families` bootstrap and shared `Role`/`Permission` RBAC kernel types live in `core/context/`).
  - `src/app/shared/`: Cross-context UI shells, domain pickers (`CurrencyCombobox`, future `AccountSelect`, `MoneyDisplay`, `sdui/` card host), pipes, directives, and generic utilities. Zero imports from `features/`.
  - `src/app/features/<bounded-context>/`: Lazy-loaded DDD Bounded Contexts matching `documentation/domain/bounded-contexts.md` (`family`, `accounts`, `ledger`, `debt-planner`, `recurring`, `budget`, `goals`). Sibling features must **never** import directly from one another; promote shared read-only contracts/pickers to `shared/` or `core/context/models/`.

---

## 2. Suffixless Naming & Mandatory Role Folders (`ADR-0022`)

- **Angular 20+ Suffixless Convention**:
  - Omit `.component`, `.service`, `.store`, `.guard`, `.interceptor`, `.pipe`, and `.dto` dot-suffixes on filenames (`members-directory.ts`, `family-api.ts`, `workspace.ts`, `auth.ts`, `translate.ts`, `family-dto.ts`, `messages-en.ts`).
  - Omit `Component` suffixes on component class names (`MembersDirectory`, `AppShell`, `InviteMemberDialog`).
- **Mandatory Role Subdirectories**: Because filenames are suffixless, every file under `core/<domain>/`, `shared/`, and `features/<context>/` (except `<context>.routes.ts`) **must** live inside an explicit role folder so its architectural role is unmistakable from its path:
  - `pages/<name>/` — Routed smart components (inject stores/APIs, orchestrate navigation & mutations)
  - `components/<name>/` — Non-routed presentational/dialog UI components (prefer pure `input()`/`output()`/`model()`)
  - `services/` — `@Injectable` API clients & stateless services (`family-api.ts`, `workspace-api.ts`, `auth.ts`, `i18n.ts`, `theme.ts`)
  - `stores/` — Signal state stores (`workspace.ts`, `active-family.ts`)
  - `guards/` — Functional route guards (`CanActivateFn`)
  - `interceptors/` — Functional HTTP interceptors (`HttpInterceptorFn`)
  - `pipes/` & `directives/` — Standalone template pipes and attribute directives
  - `models/` — Pure TypeScript interfaces, wire DTOs, `InjectionToken`s, and constants (zero functions or side effects)
  - `utils/` — Pure stateless functions (parsers, type guards, route matchers, validators)
- **Pragmatic Scaling**: Create only the role folders that contain files. Empty directories are prohibited.

---

## 3. Component Layout, Signals & Clean Code

- **Two-Tier Component Files**:
  - **Non-trivial components, all `pages/`, forms, dialogs, tables, charts, and SDUI cards**: Mandatory multi-file folder `<name>/{<name>.ts, <name>.html, <name>.css, <name>.spec.ts}` (omit `<name>.css` only when zero component-scoped CSS is needed).
  - **Trivial stateless leaves** (`<= 40` combined TS + template lines and zero custom CSS): May stay single-file until complexity grows.
- **Standalone, Signals & Zoneless**: Use standalone declarations, `ChangeDetectionStrategy.OnPush` on every component, native control flow (`@if`, `@for`, `@switch`), and Angular signals (`signal`, `computed`, `effect`, `input`, `output`, `model`).
- **Strict TypeScript & SLAP**: `strict: true` and `strictTemplates: true` are enforced. Zero `any`, zero unguarded casts. Keep methods focused (`10–30` lines target, `40` ceiling, max nesting `2`).

---

## 4. Security, Multi-Family & Financial Integrity (`ADR-0005`, `ADR-0011`, `ADR-0018`, `ADR-0021`)

- **Zero Client-Side Float Monetary Math**: Never perform monetary arithmetic in JavaScript `number` floats. Render and format backend-computed decimal values only.
- **Token & Multi-Family Policy**: Attach Cognito `IdToken` (`Authorization: Bearer <id_token>`, `email_verified === true`) via `authInterceptor`. Attach `X-Family-Id` via `familyHeaderInterceptor` strictly on family-scoped endpoints (never on `GET /profile/families`, `POST /families`, or `POST /families/{id}/members`). Clear/reload scoped view state on `WorkspaceStore` switch or `410 FAMILY_DELETED`.
- **Localized RFC 9457 Errors Only**: Map every `application/problem+json` response via `error.code` $\rightarrow$ `I18nService` EN/RU dictionary. Never display raw backend `detail` strings as primary user-facing copy.
- **Plurals**: a message that depends on a count is written as CLDR plural forms,
  `one=… | few=… | many=… | other=…` (any subset that includes `other`), and translated with
  `{ count }`; `I18nService.t` picks the form with `Intl.PluralRules`. English needs `one` and `other`,
  Russian `one`, `few`, `many` and `other`. Never write `item(s)` or an abbreviation to avoid a plural.
- **Radio groups**: a group of `role="radio"` buttons uses the shared `appRadioGroup` directive
  (`shared/directives/radio-group.ts`): one tab stop and arrow keys that select through the button's
  own `(click)`. Do not set `tabindex` on the radios or write per-component arrow-key handlers.
- **Zero Secrets**: Never commit real AWS account IDs, Cognito IDs, API Gateway URLs, or tokens in `src/environments/*`.

---

## 5. Data Loading, Forms, Charts & SDUI (`ADR-0024`)

These rules apply to all new code. Existing code is migrated step by step according to
[`REFACTORING-PLAN.md`](../../REFACTORING-PLAN.md).

- **RxJS only where streams are real**: `rxjs` may be imported only in `core/http/interceptors/`
  (`HttpInterceptorFn`), in `core/auth/` (single-flight token refresh), and in API `services/`.
  `pages/`, `components/` and `stores/` must not import `rxjs`, and that includes `firstValueFrom`.
- **Reads use `httpResource` / `resource`**: load server data with `httpResource()` (from
  `@angular/common/http`) keyed on signals, for example
  `httpResource<ListAccountsResponse>(() => familyId() ? { url, params } : undefined)`. It still goes
  through `HttpClient`, so the auth, `X-Family-Id` and RFC 9457 interceptors still apply. Changing a
  key signal cancels the stale request. Do not hand-roll request counters or `skip*Version` flags
  for this.
  Read `value()`, `isLoading()` and `error()` in templates, and call `reload()` after a mutation
  when you cannot patch the value locally.
- **Writes are `Promise`-returning API methods**: API services expose mutations as
  `async createX(req): Promise<X>` with `firstValueFrom` kept inside the service. Components
  `await` them. They never `subscribe()` or `pipe()`.
- **Forms use signal forms** (`@angular/forms/signals`, stable in v22): `form(model, schema)`,
  validators (`required`, `pattern`, `min`, `maxLength`, `validate`), the `[formField]` directive
  and `submit()`. Do not add `ReactiveFormsModule` / `FormBuilder`, and do not build one
  `signal()` per field with manual `submitted` flags. Monetary inputs stay strings and are
  validated as decimal strings (§4). Do not use the experimental `provideExperimentalWebMcpForms`
  until it is stable and reviewed against ADR-0018.
- **Field errors are tied to their control** (WCAG 3.3.1, 4.1.2): show a field's error as a
  `.fl-field-error` inside that control's `.fl-field` block, and import `FieldError`
  (`shared/directives/field-error`) in **every** component whose template uses `[formField]`: it
  applies itself to those controls, and nothing warns when the import is missing. Add
  `appFieldError` to any other control that can show an error. While the message is shown, the
  directive sets `aria-invalid="true"` on the control and adds the message's id to its
  `aria-describedby`. A message placed outside the block, or one about several controls, names
  them with `data-error-for="<control id> …"`; those control ids must be unique on the page. So
  `.fl-field` and `.fl-field-error` are an accessibility contract as well as styling: keep them
  when restyling a form. Do not set `aria-invalid` or bind `aria-describedby` to error ids by hand.
- **Charts**: draw simple series (balance history, sparklines, bars) as hand-written SVG in a
  `components/` chart. Use a chart library only for ADR-0018 Phase 1.2 visualizations (Sankey,
  treemap, waterfall), load it only inside the lazy route that needs it, and check it against the
  CSP (no `eval` and no inline `<script>`).
- **SDUI card host** (`shared/sdui/`): map `card.type` to a component in a typed `const` registry
  and render it with `NgComponentOutlet` plus an `inputs` object. Unknown types render a neutral
  fallback card, never an error. Card actions call deterministic REST endpoints only
  (ADR-0018 invariant 4).
- **LLM-produced text**: render it as text interpolation (`{{ }}`). If markdown is required, convert
  it to HTML and bind it via `[innerHTML]`, which Angular sanitizes. **Never** use
  `DomSanitizer.bypassSecurityTrust*` on content that came from a model or from user input.

---

## 6. API DTOs & Response Validation (`ADR-0025`)

Full rules: [ADR-0025](../../../documentation/decisions/0025-api-contract-and-typescript-dto-conventions.md) (rules 14–18).

- **Wire types keep wire names**: DTOs live in `models/`, end in `Dto` / `Request` / `Response`, are
  `readonly`, and use the API's snake_case. Everything else in TypeScript is lowerCamelCase (`Id`, not
  `ID`). Never add a snake_case ↔ camelCase mapping layer.
- **String-literal unions, never `enum`**, for wire enums. Treat every wire enum as extensible:
  render an unknown value with a neutral fallback, never throw.
- **No unchecked casts on HTTP data**: no `as SomeDto` on a response or on `JSON.parse` output;
  untrusted data is `unknown` until checked.
- **Zod at the boundary** (pilot: `debt-planner`, Sprint 5, accepted 2026-12-11, so the rollout to
  other features is open; done so far: `debt-planner` and the shared account lookup
  `shared/models/account-lookup.ts`; every other feature's DTOs are still plain interfaces). In a
  converted area the schema is the single definition and the type is `WireType<typeof Schema>`.
  Pass `{ parse: parseXResponse }` (built with `responseParser`, below) to `httpResource`, and parse
  write responses in the service. Use `z.object` (unknown keys stripped), never `z.strictObject`; parse
  extensible enums tolerantly. Money and decimal strings stay strings.
  Helpers in `core/http/utils/response-schema.ts` (pilot pattern: `debt-planner/models/debt-dto.ts`):
  - import `zod/mini`, not `zod`;
  - `responseParser(Schema, 'XResponse')` builds the `parse` function. A mismatch logs the issues to
    the console and throws `InvalidResponseError`, which the UI shows as `errors.INVALID_RESPONSE`;
  - `extensibleEnum([...])` keeps an unknown value as `UnknownWireValue`, so the compiler makes you
    handle it; `knownWireValue(VALUES, value)` narrows it, and the fallback label is
    `common.unknownValue`;
  - `WireType<typeof Schema>` is the deep-readonly DTO type;
  - request bodies stay hand-written `readonly` interfaces.
