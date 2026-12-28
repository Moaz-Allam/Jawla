import { ImageResponse } from "next/og";
import { CORAL, CORAL_VIEWBOX } from "@/components/brand/coral";
import { WORDMARK, WORDMARK_VIEWBOX } from "@/components/brand/logo";
import { brand } from "@/config/brand";
import { SHARE_IMAGE } from "@/lib/seo/share-image";
import messages from "../../../messages/en.json";

// Spec 0018 follow up (Ahrefs audit 2026-12-07): the picture a shared link shows when its page has
// no photo of its own (src/lib/seo/share-image.ts). Drawn once at build time with Next's image
// renderer and its bundled font, so the build fetches nothing. The wordmark is Latin on every page;
// the tagline is English because the renderer cannot shape Arabic. Outside the i18n proxy (dotted
// path), like /indexnow-key.txt.
export const dynamic = "force-static";

// Public surface tokens (context/ui-tokens.md → Public surface): the renderer takes plain colours,
// not the CSS variables. The app icon's navy with its coral on top (owner, 2026-12-28), so a shared
// link and the browser tab show the same mark. Everything is centred: small previews (WhatsApp) crop
// a centred square.
const NAVY = "#163B5C";
const CORAL_WHITE = "#F7F7F2";
const WHITE = "#FFFFFF";
const FAINT = "#C5D0DA";

const CORAL_HEIGHT = 270;
const WORDMARK_HEIGHT = 72;

export function GET() {
  const wordmarkWidth = Math.round(
    (WORDMARK_HEIGHT * WORDMARK_VIEWBOX.width) / WORDMARK_VIEWBOX.height,
  );
  const coralWidth = Math.round((CORAL_HEIGHT * CORAL_VIEWBOX.width) / CORAL_VIEWBOX.height);
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "48px 88px 44px",
        backgroundColor: NAVY,
        color: WHITE,
      }}
    >
      <svg
        width={coralWidth}
        height={CORAL_HEIGHT}
        viewBox={`0 0 ${CORAL_VIEWBOX.width} ${CORAL_VIEWBOX.height}`}
        fill={CORAL_WHITE}
      >
        <path d={CORAL} />
      </svg>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 24 }}>
        <svg
          width={wordmarkWidth}
          height={WORDMARK_HEIGHT}
          viewBox={`0 0 ${WORDMARK_VIEWBOX.width} ${WORDMARK_VIEWBOX.height}`}
          fill={WHITE}
        >
          <path fillRule="evenodd" d={WORDMARK} />
        </svg>
        <div
          style={{
            display: "flex",
            maxWidth: 580,
            fontSize: 36,
            lineHeight: 1.2,
            textAlign: "center",
          }}
        >
          {messages.home.tagline}
        </div>
      </div>
      <div style={{ display: "flex", fontSize: 26, color: FAINT }}>{brand.domain}</div>
    </div>,
    { width: SHARE_IMAGE.width, height: SHARE_IMAGE.height },
  );
}
