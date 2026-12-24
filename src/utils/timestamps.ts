import { Temporal } from "@js-temporal/polyfill";

/** Convert a JS Date to the Temporal value expected by the PostgreSQL ORM. */
export function toDatabaseDateTime(value: Date): Temporal.PlainDateTime {
  return Temporal.Instant.from(value.toISOString()).toZonedDateTimeISO("UTC").toPlainDateTime();
}

/** Convert database timestamp values (Temporal, Date, or string) to a JS Date. */
export function toJsDate(value: unknown): Date {
  if (value instanceof Date) return value;
  const text = typeof value === "string" ? value : String(value);
  return new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(text) ? text : `${text.replace(" ", "T")}Z`);
}
