export type TagGroupId =
  | "ai"
  | "data"
  | "architecture"
  | "engineering"
  | "frontend"
  | "security"
  | "other";

export interface TagGroupDefinition {
  id: TagGroupId;
  slugs: readonly string[];
}

export const TAG_GROUPS: readonly TagGroupDefinition[] = [
  {
    id: "ai",
    slugs: [
      "ai",
      "algorithm",
      "machine-learning",
      "nlp",
      "ji-qi-xue-xi",
      "dui-bi-xue-xi",
      "fen-bu-shi-xun-lian",
      "xiang-liang-hua",
      "suan-fa-ping-tai",
      "agent",
      "llm",
      "aigc",
      "chatgpt",
      "gpt",
      "mcp",
      "langchain",
      "cursor",
      "vibecoding",
      "rag",
      "tensorflow",
      "aiops",
      "tui-jian-xi-tong",
    ],
  },
  {
    id: "data",
    slugs: [
      "big-data",
      "database",
      "jian-suo",
      "zhi-shi-ku",
      "sou-suo",
      "luo-ji-biao",
      "tong-shu-ju-fu-wu",
      "redis",
      "mysql",
      "sql",
      "mongodb",
      "hbase",
      "hdfs",
      "hadoop",
      "flink",
      "spark",
      "storm",
      "elasticsearch",
      "apache-hive",
      "hive",
      "sqlite",
      "tidb",
      "shu-ju-fen-xi",
      "shu-ju-cang-ku",
      "shu-ju-zhong-tai",
      "shu-ju-zhi-li",
      "etl",
      "shi-shi-ji-suan",
      "olap",
      "lucene",
    ],
  },
  {
    id: "architecture",
    slugs: [
      "architecture",
      "distributed-systems",
      "reliability",
      "performance",
      "observability",
      "cache",
      "middleware",
      "backend",
      "java",
      "golang",
      "c",
      "python",
      "rust",
      "php",
      "ruby",
      "lua",
      "jvm",
      "linux",
      "docker",
      "kubernetes",
      "cloud",
      "rong-qi",
      "serverless",
      "paas",
      "saas",
      "dubbo",
      "kafka",
      "rocketmq",
      "nsq",
      "rabbitmq",
      "xiao-xi-dui-lie",
      "wei-fu-wu",
      "api",
      "rpc",
      "http",
      "dns",
      "websocket",
      "nginx",
      "spring",
      "spring-boot",
      "mybatis",
      "tomcat",
      "fu-zai-jun-heng",
      "ling-yu-qu-dong-she-ji",
      "she-ji-mo-shi",
      "jia-gou-she-ji",
      "xing-neng-you-hua",
      "da-liu-liang",
      "yi-bu",
      "zookeeper",
      "media",
      "rtc",
      "cdn",
      "ffmpeg",
      "basic-service-center",
      "ye-wu-zhong-tai",
      "yong-hu-zhong-tai",
      "yong-hu-zhong-xin",
      "dian-shang-ji-zhu",
    ],
  },
  {
    id: "engineering",
    slugs: [
      "project-management",
      "xiao-neng-gai-jin",
      "testing",
      "engineering",
      "yun-wei",
      "devops",
      "dan-yuan-ce-shi",
      "zi-dong-hua-ce-shi",
      "gong-xiang-ce-shi",
      "ya-ce",
      "gatling",
      "xiang-mu-guan-li",
      "tuan-dui-guan-li",
      "okr",
      "min-jie",
      "du-liang",
      "github",
      "git",
      "gitlab",
      "open-source",
      "jenkins",
      "ci-cd",
      "cicd",
      "scrum",
      "ansible",
      "intellij-idea",
      "visual-studio-code",
    ],
  },
  {
    id: "frontend",
    slugs: [
      "frontend",
      "mobile",
      "android",
      "ios",
      "javascript",
      "typescript",
      "react",
      "react-js",
      "react-native",
      "vue",
      "vue-js",
      "node-js",
      "node",
      "flutter",
      "swift",
      "objective-c",
      "kotlin",
      "webpack",
      "vite",
      "npm",
      "yarn",
      "css",
      "html",
      "canvas",
      "three-js",
      "webgl",
      "webassembly",
      "webview",
      "chrome",
      "v8",
      "redux",
      "promise",
      "electron",
      "gradle",
      "apk",
      "app-tag",
      "wei-xin-xiao-cheng-xu",
      "xiao-cheng-xu",
      "yi-dong",
      "yi-dong-duan",
      "yi-dong-ji-zhu",
      "kua-ping-tai",
      "vant",
      "sketch",
      "retrofit",
      "jquery",
      "angular",
      "angular-js",
      "svelte",
      "babel",
      "svg",
      "web-components",
      "bun",
      "dart",
      "harmonyos",
      "weex",
      "postcss",
      "flexbox",
    ],
  },
  {
    id: "security",
    slugs: [
      "security",
      "xss",
      "an-quan-ji-zhu",
      "shu-ju-an-quan",
      "quan-xian",
      "quan-xian-guan-li",
      "zi-jin-he-gui",
      "zi-sun-fang-kong",
    ],
  },
] as const;

const groupOfSlug = new Map<string, TagGroupId>();
for (const group of TAG_GROUPS) {
  for (const slug of group.slugs) groupOfSlug.set(slug, group.id);
}

export function tagGroupOf(slug: string): TagGroupId {
  return groupOfSlug.get(slug) ?? "other";
}

export interface TagLike {
  slug: string;
  name: string;
  count: number;
}

export interface TagGroup<T extends TagLike> {
  id: TagGroupId;
  count: number;
  tags: T[];
}

export function groupTags<T extends TagLike>(tags: readonly T[]): TagGroup<T>[] {
  const buckets = new Map<TagGroupId, T[]>();
  for (const tag of tags) {
    const id = tagGroupOf(tag.slug);
    const bucket = buckets.get(id) ?? [];
    bucket.push(tag);
    buckets.set(id, bucket);
  }

  return [...TAG_GROUPS.map((group) => group.id), "other" as const]
    .map((id) => {
      const list = buckets.get(id) ?? [];
      return { id, count: list.length, tags: list };
    })
    .filter((group) => group.tags.length > 0);
}
