import type { Effect } from "effect";
import type { LogFn } from "../core/context";
import type { DetailError, DiscoveryError } from "../core/errors";
import type { PoliteFetcher } from "../net/fetch";
import type { Detail, ListItem, ListKind } from "../core/model";

export interface AdapterContext {
  readonly fetcher: PoliteFetcher;
  readonly log: LogFn;
  readonly source: {
    readonly slug: string;
    readonly name: string;
    readonly listUrl: string;
  };
}

export interface SourceAdapter {
  readonly slug: string;
  readonly capabilities: {
    readonly list: ListKind;
    readonly detail: "html" | "json" | "none";
  };
  pageUrl(listUrl: string, page: number): string;
  fetchList(ctx: AdapterContext, page: number): Effect.Effect<ListItem[], DiscoveryError>;
  fetchDetail?(ctx: AdapterContext, url: string): Effect.Effect<Detail, DetailError>;
}
