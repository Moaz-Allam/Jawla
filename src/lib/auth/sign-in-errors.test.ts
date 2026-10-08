import { describe, expect, it } from "vitest";
import { mapSignInError } from "./sign-in-errors";

describe("mapSignInError (AC-2)", () => {
  it("shows one generic message for a wrong email or password", () => {
    expect(mapSignInError({ code: "invalid_credentials", status: 400 })).toBe(
      "invalid_credentials",
    );
    expect(mapSignInError({ code: "user_not_found", status: 400 })).toBe("invalid_credentials");
    expect(mapSignInError({ code: "email_not_confirmed", status: 400 })).toBe(
      "invalid_credentials",
    );
  });

  it("shows access disabled for a banned account", () => {
    expect(mapSignInError({ code: "user_banned", status: 400 })).toBe("access_disabled");
  });

  it("recognises rate limiting", () => {
    expect(mapSignInError({ code: "over_request_rate_limit", status: 429 })).toBe("rate_limited");
    expect(mapSignInError({ status: 429 })).toBe("rate_limited");
  });

  it("says when the sign in service can't be reached", () => {
    expect(mapSignInError({ name: "AuthRetryableFetchError", status: 0 })).toBe("unreachable");
    expect(mapSignInError({ name: "AuthRetryableFetchError", status: 503 })).toBe("unreachable");
    expect(mapSignInError({ status: 0 })).toBe("unreachable");
  });

  it("falls back to a generic error", () => {
    expect(mapSignInError({ status: 500 })).toBe("unexpected");
  });
});
