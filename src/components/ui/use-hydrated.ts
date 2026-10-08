"use client";

import { useSyncExternalStore } from "react";

const noop = () => () => {};

/**
 * False in the server HTML and during hydration, true once React handles events. Forms that submit
 * through onSubmit keep their submit button disabled until then: before hydration the browser would
 * fall back to a native GET submit and put what was typed (passwords included) in the URL.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}
