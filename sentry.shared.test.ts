import { describe, expect, it } from "vitest";
import { sentryDataCollection } from "./sentry.shared";

// Rule 3: tourist PII never reaches Sentry.
describe("sentryDataCollection", () => {
  it("never sends user info or request bodies", () => {
    expect(sentryDataCollection.userInfo).toBe(false);
    expect(sentryDataCollection.httpBodies).toEqual([]);
    expect(sentryDataCollection.databaseQueryData).toBe(false);
  });

  it("drops query params that can carry booking access or contact details", () => {
    for (const param of ["token", "email", "phone", "code"]) {
      expect(sentryDataCollection.urlQueryParams.deny).toContain(param);
    }
  });
});
