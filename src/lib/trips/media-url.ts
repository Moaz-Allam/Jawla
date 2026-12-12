import { mediaBase } from "@/lib/media/image-config";

// Public URL of a media file (spec 0003 value sourcing; spec 0021: served from Cloudflare R2's public
// address, NEXT_PUBLIC_MEDIA_BASE_URL, or locally from the Supabase stand-in): photos, video posters,
// and logos are fetched by this URL; Next.js resizes photos from it. NEXT_PUBLIC_* values are read
// literally so Next.js inlines them in the browser bundle.
export function mediaUrl(storagePath: string): string {
  const base = mediaBase(
    process.env.NEXT_PUBLIC_MEDIA_BASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_URL,
  );
  if (!base) {
    throw new Error(
      "Missing environment variable NEXT_PUBLIC_MEDIA_BASE_URL (or NEXT_PUBLIC_SUPABASE_URL locally). See .env.example.",
    );
  }
  const path = storagePath.split("/").map(encodeURIComponent).join("/");
  return `${base}/${path}`;
}
