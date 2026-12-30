// Who comes (spec 0033 AC-2), apart from the schemas so the form does not load Zod in the browser.

export const GROUP_TYPES = ["family", "youth", "couple", "solo", "friends"] as const;
/** Why an admin removes something, for the audit log (AC-24). */
export const REMOVE_REASON_MAX = 500;

export type GroupType = (typeof GROUP_TYPES)[number];

/** Couple and Solo fix the adults; only a family brings children. */
export const GROUP_RULES: Record<GroupType, { adults: number | null; children: boolean }> = {
  family: { adults: null, children: true },
  youth: { adults: null, children: false },
  couple: { adults: 2, children: false },
  solo: { adults: 1, children: false },
  friends: { adults: null, children: false },
};
