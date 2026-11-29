import { Effect } from "effect";
import { eq } from "drizzle-orm";
import { companies, sources, type Db } from "@boguan/database/crawler";
import { adapterFor } from "../adapters";
import { DatabaseError, DiscoveryError, dbFail, errorMessage } from "../core/errors";
import type { LogFn } from "../core/context";
import type { SourceRow } from "../core/model";

export const consoleLog = (message: string): void => {
  console.log(message);
};

export const effectLog =
  (log: (message: string) => void): LogFn =>
  (message) =>
    Effect.sync(() => log(message));

export const sourceLog =
  (log: LogFn, slug: string): LogFn =>
  (message) =>
    log(`  [${slug}] ${message}`);

export const selectEnabledSources = (
  db: Db,
  only?: string,
): Effect.Effect<SourceRow[], DatabaseError> =>
  Effect.try({
    try: () =>
      db
        .select()
        .from(sources)
        .where(eq(sources.enabled, true))
        .all()
        .filter((source) => !only || source.slug === only),
    catch: dbFail,
  });

export const adapterForSource = (
  source: SourceRow,
): Effect.Effect<ReturnType<typeof adapterFor>, DiscoveryError> =>
  Effect.try({
    try: () => adapterFor(source.adapter),
    catch: (cause) =>
      new DiscoveryError({
        source: source.slug,
        url: source.listUrl,
        message: errorMessage(cause),
        category: "config",
      }),
  });

export const companyOf = (
  db: Db,
  source: SourceRow,
): Effect.Effect<typeof companies.$inferSelect | undefined, DatabaseError> =>
  Effect.try({
    try: () => db.select().from(companies).where(eq(companies.id, source.companyId)).get(),
    catch: dbFail,
  });
