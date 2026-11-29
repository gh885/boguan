import { canonicalizeUrl, sameSite } from "@boguan/domain";
import { normalizePost, type NormalizedPost } from "../content/normalize";
import type { Candidate, KnownPost, ListItem } from "../core/model";

export interface SourceFacts {
  readonly timezone: string;
  readonly base: string;
  readonly brands: readonly string[];
  readonly force: boolean;
}

export interface PlanEnv {
  readonly facts: SourceFacts;
  readonly known: ReadonlyMap<string, KnownPost>;
  readonly bodyIds: ReadonlySet<number>;
  readonly seen: ReadonlySet<string>;
  readonly canDetail: boolean;
}

export type Decision =
  | {
      readonly _tag: "Skip";
      readonly canonicalUrl: string | null;
      readonly reason: "invalid-url" | "duplicate-in-run" | "off-site";
    }
  | {
      readonly _tag: "UnchangedNoWrite";
      readonly canonicalUrl: string;
      readonly publishedAt: string | null;
    }
  | {
      readonly _tag: "Touch";
      readonly canonicalUrl: string;
      readonly existing: KnownPost;
      readonly listLevel: NormalizedPost;
    }
  | {
      readonly _tag: "Proceed";
      readonly canonicalUrl: string;
      readonly fetchUrl: string;
      readonly needsDetail: boolean;
      readonly item: ListItem;
      readonly listLevel: NormalizedPost | null;
      readonly existing: KnownPost | null;
    };

export type ProceedDecision = Extract<Decision, { _tag: "Proceed" }>;

export type TouchDecision = Extract<Decision, { _tag: "Touch" }>;

export function planDecision(candidate: Candidate, env: PlanEnv): Decision {
  const { item } = candidate;
  const canonicalUrl = canonicalizeUrl(item.url, env.facts.base);
  if (!canonicalUrl) {
    return { _tag: "Skip", canonicalUrl: null, reason: "invalid-url" };
  }
  if (!sameSite(canonicalUrl, env.facts.base)) {
    return { _tag: "Skip", canonicalUrl, reason: "off-site" };
  }
  if (env.seen.has(canonicalUrl)) {
    return { _tag: "Skip", canonicalUrl, reason: "duplicate-in-run" };
  }

  const existing = env.known.get(canonicalUrl) ?? null;
  const verdict = normalizePost({
    item,
    timezone: env.facts.timezone,
    base: env.facts.base,
    brands: env.facts.brands,
  });
  const listLevel = verdict._tag === "Accepted" ? verdict.post : null;
  const hasBody = existing ? env.bodyIds.has(existing.id) : false;

  if (!listLevel && existing && !env.facts.force && hasBody) {
    return { _tag: "UnchangedNoWrite", canonicalUrl, publishedAt: existing.publishedAt };
  }

  const metadataChanged =
    !listLevel ||
    !existing ||
    existing.title !== listLevel.title ||
    existing.summary !== listLevel.summary ||
    existing.publishedAt !== listLevel.publishedAt;
  const needsDetail = env.canDetail && !item.body && (metadataChanged || (!!existing && !hasBody));

  if (existing && listLevel && !needsDetail && !metadataChanged && hasBody) {
    return { _tag: "Touch", canonicalUrl, existing, listLevel };
  }

  const fetchUrl = new URL(item.url, env.facts.base).toString();
  return { _tag: "Proceed", canonicalUrl, fetchUrl, needsDetail, item, listLevel, existing };
}
