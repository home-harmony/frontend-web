/**
 * A `2xx` body that does not match its Zod schema (ADR-0025 rule 17, `S5-P0-12`).
 *
 * The UI shows it as the feature's error state with code `INVALID_RESPONSE`; the details go to the
 * console only (`responseParser`), never to the user.
 */
export class InvalidResponseError extends Error {
  readonly code = 'INVALID_RESPONSE';
  /** Name of the wire type that failed, e.g. `LoanDetailResponse`. */
  readonly schemaName: string;
  override readonly cause: unknown;

  constructor(schemaName: string, cause: unknown) {
    super(`Invalid ${schemaName} response`);
    this.name = 'InvalidResponseError';
    this.schemaName = schemaName;
    this.cause = cause;
  }
}
