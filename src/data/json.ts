import type { Instant } from '../core/time.ts';

/** A parsed JSON object, read through the lenient accessors below. */
export type JsonObject = { readonly [key: string]: unknown };

/** Lenient accessors: a missing key, a wrong type or JSON null all give null. */
export const isObject = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);

export const obj = (o: JsonObject, k: string): JsonObject | null => {
  const v = own(o, k);
  return isObject(v) ? v : null;
};
export const arr = (o: JsonObject, k: string): readonly unknown[] | null => {
  const v = own(o, k);
  return Array.isArray(v) ? v : null;
};
export const str = (o: JsonObject, k: string): string | null => {
  const v = own(o, k);
  return typeof v === 'string' ? v : null;
};
export const bool = (o: JsonObject, k: string): boolean | null => {
  const v = own(o, k);
  return typeof v === 'boolean' ? v : null;
};
export const num = (o: JsonObject, k: string): number | null => {
  const v = own(o, k);
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
};

/** An ISO 8601 date-time with an offset ("2026-12-08T09:22:00+01:00", "…Z", "2026-12-08T09:10+01:00"). */
export const instant = (o: JsonObject, k: string): Instant | null => parseOffsetDateTime(str(o, k));

const OFFSET_DATE_TIME = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:\d{2})$/;

export function parseOffsetDateTime(s: string | null): Instant | null {
  if (s === null) return null;
  const m = OFFSET_DATE_TIME.exec(s);
  if (!m) return null;
  // Normalise to a form every JavaScript engine parses the same way: seconds and exactly 3 fraction digits.
  const fraction = (m[3] ?? '').padEnd(3, '0').slice(0, 3);
  const t = Date.parse(`${m[1]}:${m[2] ?? '00'}.${fraction}${m[4]}`);
  return Number.isNaN(t) ? null : t;
}

function own(o: JsonObject, k: string): unknown {
  return Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined;
}
