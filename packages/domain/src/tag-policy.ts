export const TAG_MERGES: Readonly<Record<string, string>> = {
  "react-js": "react",
  "vue-js": "vue",
  "angular-js": "angular",
  node: "node-js",
  "yi-dong-duan": "mobile",
  "yi-dong": "mobile",
  "yi-dong-ji-zhu": "mobile",
  "xing-neng-you-hua": "performance",
  "xiao-neng-gai-jin": "engineering",
  "project-management": "engineering",
  "ji-qi-xue-xi": "machine-learning",
  "distributed-system": "distributed-systems",
  "jia-gou": "architecture",
  devops: "engineering",
};

const CANONICAL_NAMES: Readonly<Record<string, string>> = {
  react: "React",
  vue: "Vue.js",
  angular: "Angular",
  "node-js": "Node.js",
  mobile: "移动端",
  performance: "性能",
  engineering: "工程效能",
  "machine-learning": "机器学习",
  "distributed-systems": "分布式系统",
  architecture: "架构",
};

export function canonicalTagName(slug: string, fallback: string): string {
  return Object.hasOwn(CANONICAL_NAMES, slug) ? CANONICAL_NAMES[slug] : fallback;
}

export function canonicalTagSlug(slug: string): string {
  return Object.hasOwn(TAG_MERGES, slug) ? TAG_MERGES[slug] : slug;
}

const ORGANIZATION_TAGS = new Set([
  "you-zan",
  "you-zan-ling-shou",
  "you-zan-mei-ye",
  "you-zan-jiao-yu",
  "you-zan-yun",
  "you-zan-ji-zhu",
  "you-zan-ce-shi",
  "you-zan-qa",
  "you-zan-wei-shang-cheng",
  "you-zan-yun-ce-shi",
  "you-zan-yan-gao-ping-tai",
  "jiao-yi-tuan-dui",
  "shu-ju-zu",
  "gong-xiang-yi-dong",
  "ling-shou-yi-dong",
  "dian-shang-yi-dong",
  "gong-xiang-ji-zhu",
  "team-introduction",
  "tech-activity",
  "2018-qian-duan-kai-fang-ri",
  "google",
  "apple",
  "microsoft",
  "apache",
  "xiao-piao",
]);

export function isTechnologyTag(slug: string): boolean {
  return !ORGANIZATION_TAGS.has(slug);
}
