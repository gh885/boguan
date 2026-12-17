export interface SourceEntry {
  companySlug: string;
  slug: string;
  name: string;
  adapter: string;
  listUrl: string;
  timezone?: string;
  lang?: string;
  priority?: number;
}

export const SOURCES: readonly SourceEntry[] = [
  {
    companySlug: "meituan",
    slug: "meituan-tech-rss",
    name: "美团技术团队",
    adapter: "meituan-rss",
    listUrl: "https://tech.meituan.com/rss.xml",
    priority: 10,
  },
  {
    companySlug: "youzan",
    slug: "youzan-tech",
    name: "有赞技术团队",
    adapter: "youzan",
    listUrl: "https://tech.youzan.com/sitemap-posts.xml",
    priority: 20,
  },
  {
    companySlug: "dewu",
    slug: "dewu-tech",
    name: "得物技术团队",
    adapter: "dewu",
    listUrl: "https://tech.dewu.com/",
    priority: 30,
  },
  {
    companySlug: "dewu",
    slug: "dewu-juejin",
    name: "得物技术（掘金）",
    adapter: "juejin",
    listUrl: "https://api.juejin.cn/content_api/v1/article/query_list?user_id=2392954206960247",
    priority: 35,
  },
  {
    companySlug: "bytedance",
    slug: "bytedance-juejin",
    name: "字节跳动技术团队（掘金）",
    adapter: "juejin",
    listUrl: "https://api.juejin.cn/content_api/v1/article/query_list?user_id=1838039172387262",
    priority: 40,
  },
  {
    companySlug: "bytedance",
    slug: "bytedance-open-juejin",
    name: "字节跳动开源（掘金）",
    adapter: "juejin",
    listUrl: "https://api.juejin.cn/content_api/v1/article/query_list?user_id=1227510999971086",
    priority: 45,
  },
  {
    companySlug: "meituan",
    slug: "meituan-juejin",
    name: "美团技术团队（掘金）",
    adapter: "juejin",
    listUrl: "https://api.juejin.cn/content_api/v1/article/query_list?user_id=3509296845313741",
    priority: 15,
  },
  {
    companySlug: "vivo",
    slug: "vivo-juejin",
    name: "vivo互联网技术（掘金）",
    adapter: "juejin",
    listUrl: "https://api.juejin.cn/content_api/v1/article/query_list?user_id=993614243303053",
    priority: 50,
  },
  {
    companySlug: "kuaishou",
    slug: "kuaishou-juejin",
    name: "快手技术（掘金）",
    adapter: "juejin",
    listUrl: "https://api.juejin.cn/content_api/v1/article/query_list?user_id=3736571181793721",
    priority: 60,
  },
  {
    companySlug: "netease-cloud-music",
    slug: "netease-cloud-music-juejin",
    name: "网易云音乐技术团队（掘金）",
    adapter: "juejin",
    listUrl: "https://api.juejin.cn/content_api/v1/article/query_list?user_id=4265760847567016",
    priority: 70,
  },
  {
    companySlug: "baidu",
    slug: "baidu-juejin",
    name: "百度Geek说（掘金）",
    adapter: "juejin",
    listUrl: "https://api.juejin.cn/content_api/v1/article/query_list?user_id=4186596000416094",
    priority: 80,
  },
  {
    companySlug: "huolala",
    slug: "huolala-juejin",
    name: "货拉拉技术（掘金）",
    adapter: "juejin",
    listUrl: "https://api.juejin.cn/content_api/v1/article/query_list?user_id=1768489241815070",
    priority: 90,
  },
  {
    companySlug: "bilibili",
    slug: "bilibili-juejin",
    name: "哔哩哔哩技术（掘金）",
    adapter: "juejin",
    listUrl: "https://api.juejin.cn/content_api/v1/article/query_list?user_id=3030701626893405",
    priority: 100,
  },
  {
    companySlug: "zcy",
    slug: "zcy-juejin",
    name: "政采云技术（掘金）",
    adapter: "juejin",
    listUrl: "https://api.juejin.cn/content_api/v1/article/query_list?user_id=3456520257288974",
    priority: 110,
  },
  {
    companySlug: "zhuanzhuan",
    slug: "zhuanzhuan-juejin",
    name: "转转技术团队（掘金）",
    adapter: "juejin",
    listUrl: "https://api.juejin.cn/content_api/v1/article/query_list?user_id=606586148237431",
    priority: 120,
  },
  {
    companySlug: "jd",
    slug: "jd-retail-juejin",
    name: "京东零售技术（掘金）",
    adapter: "juejin",
    listUrl: "https://api.juejin.cn/content_api/v1/article/query_list?user_id=4233576972293643",
    priority: 130,
  },
  {
    companySlug: "ant",
    slug: "ant-experience-juejin",
    name: "支付宝体验科技（掘金）",
    adapter: "juejin",
    listUrl: "https://api.juejin.cn/content_api/v1/article/query_list?user_id=2629687543097592",
    priority: 140,
  },
];

export const DEFAULT_SOURCE_TIME_ZONE = "Asia/Shanghai";

export const DEFAULT_SOURCE_LANG = "zh-CN";
