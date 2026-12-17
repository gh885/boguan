import type { PostCard } from "@boguan/database/web-read";
import { locales } from "./i18n/config";
import { canonicalUrl, site } from "./site";

const ORGANIZATION_ID = `${site.url}/#organization`;
const WEBSITE_ID = `${site.url}/#website`;

export interface SimpleItem {
  title: string;
  url: string;
}

export interface BreadcrumbInput {
  name: string;
  url: string;
}

export interface CompanyAbout {
  name: string;
  alternateName?: string | null;
  homepage?: string | null;
}

export interface TagAbout {
  name: string;
  groupName: string;
  tagsDirectoryUrl: string;
}

export interface EditionIssueMeta {
  issueNumber: number;
  datePublished: string;
}

function organizationNode(): Record<string, unknown> {
  return {
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    name: site.name,
    alternateName: site.nameEn,
    url: `${site.url}/`,
    logo: {
      "@type": "ImageObject",
      url: `${site.url}/og.png`,
      width: 1200,
      height: 630,
    },
    sameAs: [site.repo],
  };
}

function webSiteNode(
  description: string,
  searchUrl?: string,
  inLanguage?: string,
): Record<string, unknown> {
  return {
    "@type": "WebSite",
    "@id": WEBSITE_ID,
    name: site.name,
    alternateName: site.nameEn,
    url: `${site.url}/`,
    description,
    inLanguage: inLanguage ?? [...locales],
    publisher: { "@id": ORGANIZATION_ID },
    ...(searchUrl
      ? {
          potentialAction: {
            "@type": "SearchAction",
            target: {
              "@type": "EntryPoint",
              urlTemplate: `${searchUrl}?q={search_term_string}`,
            },
            "query-input": "required name=search_term_string",
          },
        }
      : {}),
  };
}

function breadcrumbNode(
  pageUrl: string,
  breadcrumbs: readonly BreadcrumbInput[],
): Record<string, unknown> {
  return {
    "@type": "BreadcrumbList",
    "@id": `${pageUrl}#breadcrumb`,
    itemListElement: breadcrumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: canonicalUrl(new URL(crumb.url, site.url).pathname),
    })),
  };
}

function isPostCard(item: SimpleItem | PostCard): item is PostCard {
  return "companyName" in item && "summary" in item;
}

function toListItem(item: SimpleItem | PostCard, position: number): Record<string, unknown> {
  if (!isPostCard(item)) {
    return {
      "@type": "ListItem",
      position,
      name: item.title,
      url: item.url,
    };
  }

  const keywords = item.tags.map((tag) => tag.name);
  const article: Record<string, unknown> = {
    "@type": "TechArticle",
    headline: item.title,
    url: item.url,
    inLanguage: item.lang,
    publisher: {
      "@type": "Organization",
      name: item.companyName,
      ...(item.companyNameEn && item.companyNameEn !== item.companyName
        ? { alternateName: item.companyNameEn }
        : {}),
    },
  };
  if (item.summary) article.description = item.summary;
  if (item.publishedAt) article.datePublished = item.publishedAt;
  if (item.author) {
    article.author = {
      "@type": "Person",
      name: item.author,
    };
  }
  if (keywords.length > 0) article.keywords = keywords.join(", ");
  if (item.readingMinutes !== null && item.readingMinutes > 0) {
    article.timeRequired = `PT${item.readingMinutes}M`;
  }

  return {
    "@type": "ListItem",
    position,
    url: item.url,
    item: article,
  };
}

export interface HomeJsonLdInput {
  items: readonly (SimpleItem | PostCard)[];
  total: number;
  name: string;
  description: string;
  url: string;
  searchUrl: string;
  inLanguage: string;
  dateModified?: string | null;
}

export function homeJsonLd(input: HomeJsonLdInput): Record<string, unknown> {
  const pageUrl = canonicalUrl(new URL(input.url, site.url).pathname);
  const collection: Record<string, unknown> = {
    "@type": "CollectionPage",
    "@id": `${pageUrl}#webpage`,
    name: input.name,
    description: input.description,
    url: pageUrl,
    inLanguage: input.inLanguage,
    isPartOf: { "@id": WEBSITE_ID },
    about: { "@id": ORGANIZATION_ID },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: input.total,
      itemListOrder: "https://schema.org/ItemListOrderDescending",
      itemListElement: input.items.map((item, index) => toListItem(item, index + 1)),
    },
  };
  if (input.dateModified) collection.dateModified = input.dateModified;

  return {
    "@context": "https://schema.org",
    "@graph": [
      organizationNode(),
      webSiteNode(input.description, input.searchUrl, input.inLanguage),
      collection,
    ],
  };
}

export interface CollectionJsonLdInput {
  name: string;
  description: string;
  url: string;
  inLanguage: string;
  items?: readonly (SimpleItem | PostCard)[];
  total?: number;
  positionOffset?: number;
  dateModified?: string | null;
  breadcrumbs?: readonly BreadcrumbInput[];
  aboutCompany?: CompanyAbout;
  aboutTag?: TagAbout;
  temporalCoverage?: string;
  issue?: EditionIssueMeta;
}

export function collectionJsonLd(input: CollectionJsonLdInput): Record<string, unknown> {
  const pageUrl = canonicalUrl(new URL(input.url, site.url).pathname);
  const offset = input.positionOffset ?? 0;
  const pageTypes = input.issue ? ["CollectionPage", "PublicationIssue"] : "CollectionPage";

  const page: Record<string, unknown> = {
    "@type": pageTypes,
    "@id": `${pageUrl}#webpage`,
    name: input.name,
    description: input.description,
    url: pageUrl,
    inLanguage: input.inLanguage,
    isPartOf: { "@id": WEBSITE_ID },
  };

  if (input.dateModified) page.dateModified = input.dateModified;
  if (input.temporalCoverage) page.temporalCoverage = input.temporalCoverage;
  if (input.issue) {
    page.issueNumber = input.issue.issueNumber;
    page.datePublished = input.issue.datePublished;
  }

  if (input.aboutCompany) {
    const about: Record<string, unknown> = {
      "@type": "Organization",
      name: input.aboutCompany.name,
    };
    if (
      input.aboutCompany.alternateName &&
      input.aboutCompany.alternateName !== input.aboutCompany.name
    ) {
      about.alternateName = input.aboutCompany.alternateName;
    }
    if (input.aboutCompany.homepage) about.url = input.aboutCompany.homepage;
    page.about = about;
  } else if (input.aboutTag) {
    page.about = {
      "@type": "DefinedTerm",
      name: input.aboutTag.name,
      inDefinedTermSet: {
        "@type": "DefinedTermSet",
        name: input.aboutTag.groupName,
        url: canonicalUrl(new URL(input.aboutTag.tagsDirectoryUrl, site.url).pathname),
      },
    };
  }

  if (input.items && input.items.length > 0) {
    page.mainEntity = {
      "@type": "ItemList",
      numberOfItems: input.total ?? input.items.length,
      itemListElement: input.items.map((item, index) => toListItem(item, offset + index + 1)),
    };
  } else if (input.total !== undefined) {
    page.mainEntity = {
      "@type": "ItemList",
      numberOfItems: input.total,
    };
  }

  const graph: Record<string, unknown>[] = [
    organizationNode(),
    webSiteNode(input.description),
    page,
  ];

  if (input.breadcrumbs && input.breadcrumbs.length > 0) {
    page.breadcrumb = { "@id": `${pageUrl}#breadcrumb` };
    graph.push(breadcrumbNode(pageUrl, input.breadcrumbs));
  }

  return {
    "@context": "https://schema.org",
    "@graph": graph,
  };
}

export interface FeedPageJsonLdInput {
  name: string;
  description: string;
  url: string;
  inLanguage: string;
  feedUrl: string;
  dateModified?: string | null;
  breadcrumbs?: readonly BreadcrumbInput[];
}

export function feedPageJsonLd(input: FeedPageJsonLdInput): Record<string, unknown> {
  const pageUrl = canonicalUrl(new URL(input.url, site.url).pathname);
  const page: Record<string, unknown> = {
    "@type": "WebPage",
    "@id": `${pageUrl}#webpage`,
    name: input.name,
    description: input.description,
    url: pageUrl,
    inLanguage: input.inLanguage,
    isPartOf: { "@id": WEBSITE_ID },
    mainEntity: {
      "@type": "DataFeed",
      name: input.name,
      url: input.feedUrl,
      encodingFormat: "application/rss+xml",
    },
  };
  if (input.dateModified) page.dateModified = input.dateModified;

  const graph: Record<string, unknown>[] = [
    organizationNode(),
    webSiteNode(input.description),
    page,
  ];

  if (input.breadcrumbs && input.breadcrumbs.length > 0) {
    page.breadcrumb = { "@id": `${pageUrl}#breadcrumb` };
    graph.push(breadcrumbNode(pageUrl, input.breadcrumbs));
  }

  return {
    "@context": "https://schema.org",
    "@graph": graph,
  };
}
