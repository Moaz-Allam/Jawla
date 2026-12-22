"use server";

import { z } from "zod";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { requireListingEditor } from "@/lib/auth/session";
import { removeMediaFiles } from "./server";

// Spec 0027: when the browser cannot finish an upload (a failed PUT, or a video whose poster did not
// arrive), it hands the prepared paths back here. The database releases only files the caller may
// delete and nothing uses (an agency: its own folders; an admin: any), so a crafted call can never
// remove a live file.

const discardSchema = z.object({
  paths: z.array(z.string().min(1).max(200)).min(1).max(2),
});

export async function discardUploads(input: unknown): Promise<ActionResult> {
  const guard = await requireListingEditor();
  if (!guard.ok) return guard;

  const parsed = discardSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");

  await removeMediaFiles(guard.supabase, parsed.data.paths, { operation: "discard" });
  return ok(undefined);
}
