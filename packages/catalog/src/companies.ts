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
];
