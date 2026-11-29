import { companies, sources, type Db } from "@boguan/database/ops";

export function seedDewuSource(db: Db): {
  company: typeof companies.$inferSelect;
  source: typeof sources.$inferSelect;
} {
  const company = db
    .insert(companies)
    .values({ slug: "dewu", name: "得物", nameEn: "Dewu" })
    .returning()
    .get();
  const source = db
    .insert(sources)
    .values({
      companyId: company.id,
      slug: "dewu-tech",
      name: "得物技术团队",
      adapter: "dewu",
      listUrl: "https://tech.dewu.com/",
    })
    .returning()
    .get();
  return { company, source };
}
