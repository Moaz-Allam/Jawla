"use client";

import * as Sentry from "@sentry/nextjs";
import posthog from "posthog-js";
import { useEffect } from "react";

/**
 * Spec 0002 AC-16: no session recording on staff pages (they show temporary passwords, staff email,
 * and phone). instrumentation-client.ts never starts a recorder on a staff URL; this also stops one
 * that is already running when someone navigates here from a public page.
 */
export function StaffPrivacy() {
  useEffect(() => {
    if (posthog.__loaded) posthog.stopSessionRecording();
    void Sentry.getReplay()?.stop();
  }, []);
  return null;
}
