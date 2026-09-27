// Shared Sentry settings for client, server, and edge.
// Rule 3 (project-overview §4): tourist PII (name, email, phone, nationality) never leaves our system,
// so user info, request bodies, identifying headers/cookies, and sensitive query params are dropped.

export const sentryDsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

export const sentryEnvironment =
  process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.VERCEL_ENV ?? process.env.NODE_ENV;

const denyIdentifying = ["forwarded", "-ip", "remote-", "via", "-user"];

export const sentryDataCollection = {
  userInfo: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  httpBodies: [],
  httpHeaders: { deny: denyIdentifying },
  cookies: { deny: denyIdentifying },
  urlQueryParams: { deny: [...denyIdentifying, "token", "email", "phone", "code"] },
};
