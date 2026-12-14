import * as z from 'zod/mini';
import { InvalidResponseError } from '../models/invalid-response-error';

/** Wire DTOs are read-only all the way down (rules §6); Zod infers mutable types. */
export type DeepReadonly<T> = T extends string | number | boolean | bigint | null | undefined
  ? T
  : T extends readonly (infer U)[]
    ? readonly DeepReadonly<U>[]
    : { readonly [K in keyof T]: DeepReadonly<T[K]> };

/** The TypeScript type of a response schema: the schema is the single definition (ADR-0025 rule 17). */
export type WireType<S extends z.ZodMiniType> = DeepReadonly<z.infer<S>>;

declare const unknownWireValue: unique symbol;

/**
 * A wire enum value this client does not know yet. It stays a string at runtime, but the type keeps
 * it apart from the known values, so every `switch` or lookup needs its neutral fallback.
 */
export type UnknownWireValue = string & { readonly [unknownWireValue]: true };

/**
 * Schema for a wire enum the server may extend (ADR-0025 rule 17): known values keep their literal
 * type, any other string is accepted as `UnknownWireValue` instead of failing the whole response.
 */
export function extensibleEnum<const T extends readonly [string, ...string[]]>(values: T) {
  const known: ReadonlySet<string> = new Set(values);
  return z.pipe(
    z.string(),
    z.transform((value): T[number] | UnknownWireValue =>
      known.has(value) ? (value as T[number]) : (value as UnknownWireValue),
    ),
  );
}

/** The known value of an extensible wire enum, or `null` for a value this client does not know. */
export function knownWireValue<T extends string>(
  values: readonly T[],
  value: T | UnknownWireValue,
): T | null {
  return (values as readonly string[]).includes(value) ? (value as T) : null;
}

/**
 * Parser for `httpResource`'s `parse` option and for write responses. A mismatch logs the Zod issues
 * to the console and throws `InvalidResponseError` (code `INVALID_RESPONSE`).
 */
export function responseParser<S extends z.ZodMiniType>(
  schema: S,
  schemaName: string,
): (raw: unknown) => WireType<S> {
  return (raw: unknown) => {
    const result = z.safeParse(schema, raw);
    if (!result.success) {
      console.error(`[INVALID_RESPONSE] ${schemaName}`, result.error.issues);
      throw new InvalidResponseError(schemaName, result.error);
    }
    return result.data as WireType<S>;
  };
}
