import type { ReactNode } from "react";

// Inline feedback after an action. Errors are announced immediately (role="alert"); success and
// info politely (role="status"). Colour is always paired with text, never the only signal.

export type NoticeTone = "error" | "success" | "info";

const tones: Record<NoticeTone, string> = {
  error: "border-danger/40 bg-danger/5 text-danger",
  success: "border-success/40 bg-success/5 text-success",
  info: "border-primary/20 bg-primary/5 text-ink",
};

export function Notice({
  tone,
  children,
  className = "",
}: {
  tone: NoticeTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-control border px-4 py-3 text-small font-semibold ${tones[tone]} ${className}`}
    >
      {children}
    </div>
  );
}
