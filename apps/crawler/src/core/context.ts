import { Context, type Effect } from "effect";
import type { BodyStore } from "@boguan/body-store";
import type { Db } from "@boguan/database/crawler";
import type { PoliteFetcher } from "../net/fetch";

export type LogFn = (message: string) => Effect.Effect<void>;

export class CrawlDb extends Context.Service<CrawlDb, Db>()("boguan/crawler/CrawlDb") {}

export class HttpFetcher extends Context.Service<HttpFetcher, PoliteFetcher>()(
  "boguan/crawler/HttpFetcher",
) {}

export class Bodies extends Context.Service<Bodies, BodyStore>()("boguan/crawler/Bodies") {}

export class CrawlLog extends Context.Service<CrawlLog, LogFn>()("boguan/crawler/CrawlLog") {}

export type Deps = CrawlDb | HttpFetcher | Bodies | CrawlLog;
