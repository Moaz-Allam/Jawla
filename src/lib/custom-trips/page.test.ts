import { beforeEach, expect, it, vi } from "vitest";

// Spec 0032 AC-1, AC-25: who may open a Custom trips page.

let mode = "on";
let session: { status: string; email?: string | null } = { status: "tourist", email: "a@b.co" };
const leave = (where: string) => {
  throw new Error(where);
};

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => leave("404"),
  redirect: (path: string) => leave(path),
}));
vi.mock("@/i18n/navigation", () => ({
  redirect: ({ href, locale }: { href: string; locale: string }) => leave(`${locale} ${href}`),
}));
vi.mock("@/lib/tourists/queries", () => ({ getTouristSession: async () => session }));
vi.mock("./queries", () => ({ customTripsMode: async () => mode }));

const { requireCustomTripsPage } = await import("./page");

beforeEach(() => {
  mode = "on";
  session = { status: "tourist", email: "a@b.co" };
});

it("opens for a signed in tourist, in a test too", async () => {
  await expect(requireCustomTripsPage("en", "/custom-trips")).resolves.toBeUndefined();
  mode = "test";
  await expect(requireCustomTripsPage("en", "/custom-trips")).resolves.toBeUndefined();
});

it("is a 404 for everyone while off, signed out or not", async () => {
  mode = "off";
  await expect(requireCustomTripsPage("en", "/custom-trips")).rejects.toThrow("404");
  session = { status: "anonymous" };
  await expect(requireCustomTripsPage("en", "/custom-trips")).rejects.toThrow("404");
});

it("sends a signed out visitor to sign in and back", async () => {
  session = { status: "anonymous" };
  await expect(requireCustomTripsPage("ar", "/custom-trips/new")).rejects.toThrow(
    "/ar/sign-in?next=%2Far%2Fcustom-trips%2Fnew",
  );
});

it("sends staff to their own area", async () => {
  session = { status: "other" };
  await expect(requireCustomTripsPage("en", "/custom-trips")).rejects.toThrow("en /staff");
});
