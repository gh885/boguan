import { defineMiddleware } from "astro:middleware";
import { captureSentryException, initSentry, logSentry, withSentrySpan } from "./lib/sentry.server";

initSentry();

export const onRequest = defineMiddleware(async (context, next) => {
  const route = context.routePattern ?? context.url.pathname;
  const method = context.request.method;
  return withSentrySpan(
    {
      name: `${method} ${route}`,
      op: "http.server",
      attributes: { "http.request.method": method, "http.route": route },
    },
    async () => {
      try {
        const response = await next();
        if (response.status >= 500) {
          logSentry("error", "web response failed", {
            method,
            route,
            status: response.status,
          });
        }
        return response;
      } catch (error) {
        logSentry("error", "web request failed", { method, route, status: 500 });
        captureSentryException(error, { route, method });
        throw error;
      }
    },
  );
});
