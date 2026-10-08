import { MEDIA_PUBLIC_PATH } from "@/lib/media/image-config";
import { supabaseUrl } from "@/lib/supabase/env";

// Public URL of a file in the `media` bucket (spec 0003 value sourcing): photos, video posters, and
// logos are fetched by this URL; Next.js resizes photos from it.
export function mediaUrl(storagePath: string): string {
  const base = supabaseUrl().replace(/\/+$/, "");
  const path = storagePath.split("/").map(encodeURIComponent).join("/");
  return `${base}${MEDIA_PUBLIC_PATH}${path}`;
}
