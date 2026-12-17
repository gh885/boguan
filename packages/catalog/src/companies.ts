export interface CompanyEntry {
  slug: string;
  name: string;
  nameEn?: string;
  homepage?: string;
}

export const COMPANIES: readonly CompanyEntry[] = [
  { slug: "meituan", name: "美团", nameEn: "Meituan", homepage: "https://tech.meituan.com/" },
  { slug: "youzan", name: "有赞", nameEn: "Youzan", homepage: "https://tech.youzan.com/" },
  { slug: "dewu", name: "得物", nameEn: "Dewu", homepage: "https://tech.dewu.com/" },
  {
    slug: "bytedance",
    name: "字节跳动",
    nameEn: "ByteDance",
    homepage: "https://juejin.cn/user/1838039172387262",
  },
  {
    slug: "kuaishou",
    name: "快手",
    nameEn: "Kuaishou",
    homepage: "https://juejin.cn/user/3736571181793721",
  },
  {
    slug: "vivo",
    name: "vivo",
    nameEn: "vivo",
    homepage: "https://juejin.cn/user/993614243303053",
  },
  {
    slug: "netease-cloud-music",
    name: "网易云音乐",
    nameEn: "NetEase Cloud Music",
    homepage: "https://juejin.cn/user/4265760847567016",
  },
  {
    slug: "baidu",
    name: "百度",
    nameEn: "Baidu",
    homepage: "https://juejin.cn/user/4186596000416094",
  },
  {
    slug: "huolala",
    name: "货拉拉",
    nameEn: "Huolala",
    homepage: "https://juejin.cn/user/1768489241815070",
  },
  {
    slug: "bilibili",
    name: "哔哩哔哩",
    nameEn: "Bilibili",
    homepage: "https://juejin.cn/user/3030701626893405",
  },
  {
    slug: "zcy",
    name: "政采云",
    nameEn: "ZCY",
    homepage: "https://juejin.cn/user/3456520257288974",
  },
  {
    slug: "zhuanzhuan",
    name: "转转",
    nameEn: "Zhuanzhuan",
    homepage: "https://juejin.cn/user/606586148237431",
  },
  {
    slug: "jd",
    name: "京东",
    nameEn: "JD.com",
    homepage: "https://juejin.cn/user/4233576972293643",
  },
  {
    slug: "ant",
    name: "蚂蚁集团",
    nameEn: "Ant Group",
    homepage: "https://juejin.cn/user/2629687543097592",
  },
];
