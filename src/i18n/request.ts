import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { routing } from "./routing";

type Tree = { [key: string]: string | Tree };

/** English fills any key Arabic does not have yet (staff screens: the admin namespace). */
function withFallback(base: Tree, over: Tree): Tree {
  const out: Tree = { ...base };
  for (const [key, value] of Object.entries(over)) {
    const current = out[key];
    out[key] =
      typeof value === "object" && typeof current === "object"
        ? withFallback(current, value)
        : value;
  }
  return out;
}

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  const messages = (await import(`../../messages/${locale}.json`)).default as Tree;
  if (locale === "en") return { locale, messages };
  // Owner 2026-12-11: the agency portal reuses the admin trip editor; its Arabic text is not
  // written yet, so the English admin strings fill the gaps.
  const en = (await import("../../messages/en.json")).default as Tree;
  return {
    locale,
    messages: {
      ...messages,
      admin: withFallback(en.admin as Tree, (messages.admin as Tree | undefined) ?? {}),
    },
  };
});
