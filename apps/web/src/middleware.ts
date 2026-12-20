import { defineMiddleware } from "astro:middleware";
import { captureSentryException, initSentry } from "./lib/sentry.server";

initSentry();

export const onRequest = defineMiddleware(async (context, next) => {
  try {
    return await next();
  } catch (error) {
    captureSentryException(error, {
      route: context.routePattern ?? context.url.pathname,
      method: context.request.method,
    });
    throw error;
  }
});
