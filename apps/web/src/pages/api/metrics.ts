import type { APIRoute } from "astro";
import { isAutomatedUserAgent, parseProductMetric } from "../../lib/product-metrics";
import { site } from "../../lib/site";

export const prerender = false;

export const POST: APIRoute = async ({ request, url }) => {
  const origin = request.headers.get("origin");
  const expectedOrigin = import.meta.env.PROD ? new URL(site.url).origin : url.origin;
  if (origin !== expectedOrigin || request.headers.get("dnt") === "1")
    return new Response(null, { status: 403 });
  if (isAutomatedUserAgent(request.headers.get("user-agent")))
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  if (Number(request.headers.get("content-length") ?? 0) > 256)
    return new Response(null, { status: 413 });
  const reader = request.body?.getReader();
  if (!reader) return new Response(null, { status: 400 });
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 256) {
        await reader.cancel();
        return new Response(null, { status: 413 });
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }
  const metric = parseProductMetric(value);
  if (!metric) return new Response(null, { status: 400 });
  console.log(JSON.stringify({ metric: "boguan-product", ...metric }));
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
};
