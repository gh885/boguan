import { Effect } from "effect";
import { eq } from "drizzle-orm";
import { HIDDEN_NON_ARTICLE, contentHash, isNonArticle } from "@boguan/domain";
import { posts, upsertPostFts, type Db } from "@boguan/database/crawler";
import type { BodyStore } from "@boguan/body-store";
import { DatabaseError, errorMessage } from "./errors";
import type { NormalizedPost } from "./normalize";
import type { TouchDecision } from "./plan";
import { TagResolver, writePostTags } from "./tags";
import type { KnownPost, SourceRow } from "./types";

export interface CommitEnv {
  readonly db: Db;
  readonly bodies: BodyStore;
  readonly resolver: TagResolver;
  readonly unmapped: Set<string>;
}

export interface CommitInput {
  readonly source: SourceRow;
  readonly post: NormalizedPost;
  readonly existing: KnownPost | null;
}

export interface CommitOutcome {
  readonly kind: "inserted" | "updated" | "unchanged";
  readonly canonicalUrl: string;
  readonly publishedAt: string | null;
}

export const commitPost = (
  env: CommitEnv,
  input: CommitInput,
): Effect.Effect<CommitOutcome, DatabaseError> =>
  Effect.try({
    try: () => {
      const { db, bodies, resolver } = env;
      const { source, post, existing } = input;
      const resolvedTags = resolver.resolve(post.tags, env.unmapped);
      const hidden = isNonArticle(
        post.title,
        resolvedTags.map((tag) => tag.slug),
      );
      const visibility = hidden
        ? { isVisible: false, hiddenReason: HIDDEN_NON_ARTICLE }
        : { isVisible: true, hiddenReason: null };

      const body = post.body || (existing ? (bodies.read(existing.id) ?? "") : "");
      const hash = contentHash(post.title, post.summary, body);
      const now = new Date().toISOString();

      if (!existing) {
        const inserted = db.$client.transaction(() => {
          const row = db
            .insert(posts)
            .values({
              sourceId: source.id,
              companyId: source.companyId,
              canonicalUrl: post.canonicalUrl,
              title: post.title,
              titleNorm: post.titleNorm,
              summary: post.summary,
              lang: source.lang,
              author: post.author,
              publishedAt: post.publishedAt,
              publishedAtRaw: post.publishedAtRaw,
              publishedYear: post.publishedYear,
              readingMinutes: post.readingMinutes,
              hasCode: post.hasCode,
              coverUrl: post.coverUrl,
              contentHash: hash,
              ...visibility,
            })
            .returning()
            .get();
          bodies.put(row.id, body);
          upsertPostFts(db, row.id, post.title, body);
          writePostTags(db, row.id, resolvedTags, post);
          return row;
        })();
        return {
          kind: "inserted" as const,
          canonicalUrl: inserted.canonicalUrl,
          publishedAt: post.publishedAt,
        };
      }

      if (hash === existing.contentHash) {
        db.update(posts)
          .set({
            lastSeenAt: now,
            publishedAt: existing.publishedAt ?? post.publishedAt,
            publishedYear: existing.publishedYear ?? post.publishedYear,
            readingMinutes: post.readingMinutes ?? existing.readingMinutes,
            hasCode: post.hasCode ?? existing.hasCode,
          })
          .where(eq(posts.id, existing.id))
          .run();
        return {
          kind: "unchanged" as const,
          canonicalUrl: post.canonicalUrl,
          publishedAt: post.publishedAt,
        };
      }

      db.$client.transaction(() => {
        db.update(posts)
          .set({
            title: post.title,
            titleNorm: post.titleNorm,
            summary: post.summary,
            author: post.author,
            publishedAt: post.publishedAt,
            publishedAtRaw: post.publishedAtRaw,
            publishedYear: post.publishedYear,
            readingMinutes: post.readingMinutes ?? existing.readingMinutes,
            hasCode: post.hasCode ?? existing.hasCode,
            coverUrl: post.coverUrl,
            contentHash: hash,
            lastSeenAt: now,
            ...(existing.hiddenReason && existing.hiddenReason !== HIDDEN_NON_ARTICLE
              ? {}
              : visibility),
            duplicateOfId: null,
          })
          .where(eq(posts.id, existing.id))
          .run();

        if (body) bodies.put(existing.id, body);
        upsertPostFts(db, existing.id, post.title, body);
        writePostTags(db, existing.id, resolvedTags, post);
      })();

      return {
        kind: "updated" as const,
        canonicalUrl: post.canonicalUrl,
        publishedAt: post.publishedAt,
      };
    },
    catch: (cause) => new DatabaseError({ message: errorMessage(cause) }),
  });

export const touchPost = (db: Db, decision: TouchDecision): Effect.Effect<void, DatabaseError> =>
  Effect.try({
    try: () => {
      db.update(posts)
        .set({
          lastSeenAt: new Date().toISOString(),
          publishedYear: decision.existing.publishedYear ?? decision.listLevel.publishedYear,
          readingMinutes: decision.existing.readingMinutes ?? decision.listLevel.readingMinutes,
          hasCode: decision.listLevel.hasCode ?? decision.existing.hasCode,
        })
        .where(eq(posts.id, decision.existing.id))
        .run();
    },
    catch: (cause) => new DatabaseError({ message: errorMessage(cause) }),
  });
