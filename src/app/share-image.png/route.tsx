import { ImageResponse } from "next/og";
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
// not the CSS variables. Ink background with white text, as the public footer. Everything is centred:
// small previews (WhatsApp) crop a centred square.
const INK = "#1A1A17";
const WHITE = "#FFFFFF";
const INK_FAINT = "#B4B4B4";
const TILES = ["#FFF6C7", "#FFDFCD", "#FEDBE5", "#D2E6F6"] as const;

const WORDMARK_HEIGHT = 150;

export function GET() {
  const wordmarkWidth = Math.round(
    (WORDMARK_HEIGHT * WORDMARK_VIEWBOX.width) / WORDMARK_VIEWBOX.height,
  );
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "72px 88px",
        backgroundColor: INK,
        color: WHITE,
      }}
    >
      <div style={{ display: "flex", gap: 14 }}>
        {TILES.map((colour) => (
          <div
            key={colour}
            style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: colour }}
          />
        ))}
      </div>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 40 }}>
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
            maxWidth: 760,
            fontSize: 48,
            lineHeight: 1.2,
            textAlign: "center",
          }}
        >
          {messages.home.tagline}
        </div>
      </div>
      <div style={{ display: "flex", fontSize: 30, color: INK_FAINT }}>{brand.domain}</div>
    </div>,
    { width: SHARE_IMAGE.width, height: SHARE_IMAGE.height },
  );
}
