import type { UploadTicket } from "./types";

// Spec 0021: the browser PUTs each file straight to Cloudflare R2 with the upload the server signed
// for that exact path, type, and size. The browser sets the body's length itself; R2 refuses a file
// whose type or size differs from the signed ones. Nothing secret is used here.

/** Uploads one file with its signed ticket; true when storage accepted it. */
export async function putUpload(ticket: UploadTicket, body: Blob): Promise<boolean> {
  try {
    const response = await fetch(ticket.url, {
      method: "PUT",
      body,
      headers: ticket.headers,
      credentials: "omit",
    });
    return response.ok;
  } catch {
    return false;
  }
}
