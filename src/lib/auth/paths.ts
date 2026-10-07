// Staff URLs (spec 0002 AC-16): session recording never starts on these, in either language.
// Kept free of imports so instrumentation-client.ts can use it before anything else loads.

const STAFF_SECTIONS = ["login", "staff", "admin", "portal", "account", "access-disabled"];
const STAFF_PATH = new RegExp(`^(?:/ar)?/(?:${STAFF_SECTIONS.join("|")})(?:/|$)`);

export function isStaffPath(pathname: string): boolean {
  return STAFF_PATH.test(pathname);
}
