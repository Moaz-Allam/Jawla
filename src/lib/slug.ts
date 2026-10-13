// Slug rules shared by the admin forms (spec 0002 AC-5, spec 0003 AC-1) and the public pages that
// validate a slug from the address before any read. The database enforces the same pattern.

export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const SLUG_MAX = 60;
