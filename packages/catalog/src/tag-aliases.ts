export interface TagAliasEntry {
  raw: string;
  slug: string;
}

export const TAG_ALIASES: readonly TagAliasEntry[] = [
  { raw: "bigdata", slug: "big-data" },
  { raw: "big data", slug: "big-data" },
  { raw: "大前端", slug: "frontend" },
  { raw: "测试", slug: "testing" },
  { raw: "java", slug: "java" },
  { raw: "golang", slug: "golang" },
  { raw: "ai&数据", slug: "ai" },
  { raw: "运维&稳定生产", slug: "reliability" },
  { raw: "技术思考", slug: "engineering" },
  { raw: "音视频", slug: "media" },
  { raw: "云原生", slug: "cloud" },
  { raw: "直播", slug: "media" },
  { raw: "音视频开发", slug: "media" },
  { raw: "视频编码", slug: "media" },
  { raw: "客户端", slug: "mobile" },
  { raw: "前端框架", slug: "frontend" },
  { raw: "浏览器", slug: "frontend" },
  { raw: "服务器", slug: "backend" },
  { raw: "分布式", slug: "distributed-systems" },
  { raw: "监控", slug: "observability" },
  { raw: "数据结构", slug: "algorithm" },
  { raw: "排序算法", slug: "algorithm" },
  { raw: "数据挖掘", slug: "big-data" },
  { raw: "深度学习", slug: "ai" },
  { raw: "神经网络", slug: "ai" },
  { raw: "图像识别", slug: "ai" },
  { raw: "计算机视觉", slug: "ai" },
];
