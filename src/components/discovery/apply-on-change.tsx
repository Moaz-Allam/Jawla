"use client";

import { type ReactNode, useEffect, useRef } from "react";

// Spec 0013 round 4, AC-22: list filters apply as soon as the tourist changes them. A native
// `change` event fires when a checkbox or select changes, and when a text field is left with a new
// value, so nothing fires while typing. Enter in a text field submits too: the filter form has two
// price fields and (with JavaScript) no submit button, so the browser's own Enter submission would
// not happen. The forms stay plain GET forms: without JavaScript their `<noscript>` button submits.

export function ApplyOnChange({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const onChange = (event: Event) => {
      const target = event.target as HTMLInputElement | HTMLSelectElement | null;
      target?.form?.requestSubmit();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.isComposing) return;
      const target = event.target;
      if (!(target instanceof HTMLInputElement)) return;
      if (target.type === "checkbox" || target.type === "radio") return;
      event.preventDefault();
      target.form?.requestSubmit();
    };
    element.addEventListener("change", onChange);
    element.addEventListener("keydown", onKeyDown);
    return () => {
      element.removeEventListener("change", onChange);
      element.removeEventListener("keydown", onKeyDown);
    };
  }, []);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
