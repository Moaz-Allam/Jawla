"use client";

import Script from "next/script";
import { useCallback, useEffect, useRef } from "react";

// Cloudflare Turnstile in managed mode (spec 0004 AC-11), rendered explicitly so the page can reset
// it: a token works once, so every Reserve Now attempt needs a fresh one. Invisible for most
// visitors; Cloudflare shows a checkbox only when it is unsure. Loaded from Cloudflare's script tag
// (no package). The server checks every token; nothing here is trusted.

type WidgetId = string;
type RenderOptions = {
  sitekey: string;
  action: string;
  language: string;
  appearance: "always" | "execute" | "interaction-only";
  size: "normal" | "flexible" | "compact";
  callback: (token: string) => void;
  "expired-callback": () => void;
  "error-callback": () => boolean;
  "timeout-callback": () => void;
};
type TurnstileApi = {
  render: (container: HTMLElement, options: RenderOptions) => WidgetId;
  reset: (widgetId: WidgetId) => void;
  remove: (widgetId: WidgetId) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

type Props = {
  siteKey: string;
  action: string;
  locale: string;
  /** A new token, or "" when the last one expired or the check failed. */
  onToken: (token: string) => void;
  /** Bump to discard the current token and get a new one (after it was used). */
  resetKey: number;
};

export function TurnstileWidget({ siteKey, action, locale, onToken, resetKey }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<WidgetId | null>(null);
  const tokenHandler = useRef(onToken);

  useEffect(() => {
    tokenHandler.current = onToken;
  }, [onToken]);

  const render = useCallback(() => {
    if (!container.current || widgetId.current !== null || !window.turnstile) return;
    widgetId.current = window.turnstile.render(container.current, {
      sitekey: siteKey,
      action,
      language: locale,
      appearance: "interaction-only",
      size: "flexible",
      callback: (token) => tokenHandler.current(token),
      "expired-callback": () => tokenHandler.current(""),
      "timeout-callback": () => tokenHandler.current(""),
      // Returning true tells Turnstile the error is handled (no console noise); the button stays
      // disabled and the server would refuse anyway.
      "error-callback": () => {
        tokenHandler.current("");
        return true;
      },
    });
  }, [siteKey, action, locale]);

  // The script may already be loaded (client navigation back to the page).
  useEffect(() => {
    render();
    return () => {
      if (widgetId.current !== null) window.turnstile?.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [render]);

  useEffect(() => {
    if (resetKey === 0 || widgetId.current === null) return;
    tokenHandler.current("");
    window.turnstile?.reset(widgetId.current);
  }, [resetKey]);

  return (
    <>
      <Script src={SCRIPT_URL} strategy="afterInteractive" onReady={render} />
      <div ref={container} className="empty:hidden" />
    </>
  );
}
