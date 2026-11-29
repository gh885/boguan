export { defaultDatabasePath, openDatabase, type Db } from "./connection";
export { dedupe } from "./maintenance/dedupe";
export {
  checkFts,
  deletePostFts,
  postIds,
  rebuildAllPostFts,
  upsertPostFts,
  type FtsReport,
} from "./maintenance/fts";
export { countPosts } from "./queries/posts";
export { migrateDatabase, migrationsFolder } from "./migrate";
export * from "./schema";
