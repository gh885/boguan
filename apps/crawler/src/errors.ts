import { Schema } from "effect";

export type FailureCategory =
  | "robots"
  | "scope"
  | "http"
  | "network"
  | "parse"
  | "title"
  | "config";

export class DiscoveryError extends Schema.TaggedError<DiscoveryError>()("DiscoveryError", {
  source: Schema.String,
  url: Schema.String,
  message: Schema.String,
  category: Schema.String,
}) {}

export class DetailError extends Schema.TaggedError<DetailError>()("DetailError", {
  url: Schema.String,
  message: Schema.String,
  category: Schema.String,
}) {}

export class FetchError extends Schema.TaggedError<FetchError>()("FetchError", {
  url: Schema.String,
  message: Schema.String,
  category: Schema.String,
}) {}

export class DatabaseError extends Schema.TaggedError<DatabaseError>()("DatabaseError", {
  message: Schema.String,
}) {}

export class NoSourcesError extends Schema.TaggedError<NoSourcesError>()("NoSourcesError", {
  message: Schema.String,
}) {}

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export const errorCategory = (cause: unknown, fallback: FailureCategory): FailureCategory => {
  if (cause instanceof FetchError) return cause.category as FailureCategory;
  if (cause instanceof DetailError) return cause.category as FailureCategory;
  if (cause instanceof DiscoveryError) return cause.category as FailureCategory;
  return fallback;
};
