import type { Metadata } from "next";
import type { ReactNode } from "react";
import { StaffPrivacy } from "@/components/staff/staff-privacy";

// Every staff page (login, admin, portal, account, access disabled): never indexed (AC-17), never
// session recorded (AC-16).
export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true },
};

export default function StaffLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <StaffPrivacy />
      {children}
    </>
  );
}
