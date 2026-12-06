// Hand written email markup (spec 0004: no template package). Every interpolated value is escaped
// here; messages never carry markup. Inline styles only: email clients drop style sheets.

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const COLORS = { primary: "#163b5c", ink: "#20262d", muted: "#68727d", line: "#e3e7eb" };

export function paragraph(text: string, muted = false): string {
  const color = muted ? COLORS.muted : COLORS.ink;
  return `<p style="margin:0 0 12px;color:${color};font-size:15px;line-height:1.5">${escapeHtml(text)}</p>`;
}

/** A paragraph whose text contains `url` once: that part becomes a link (both escaped). */
export function paragraphWithLink(text: string, url: string, muted = false): string {
  const color = muted ? COLORS.muted : COLORS.ink;
  const shown = escapeHtml(url);
  const anchor = `<a href="${shown}" style="color:${COLORS.primary}">${shown}</a>`;
  const html = escapeHtml(text).replace(shown, () => anchor);
  return `<p style="margin:0 0 12px;color:${color};font-size:15px;line-height:1.5">${html}</p>`;
}

/** Trip content is English plain text (spec 0003): marked so Arabic emails lay it out correctly. */
export function content(text: string): string {
  return `<span lang="en" dir="auto">${escapeHtml(text)}</span>`;
}

export function heading(text: string): string {
  return `<h2 style="margin:24px 0 8px;color:${COLORS.ink};font-size:17px">${escapeHtml(text)}</h2>`;
}

/** A label and a value; `valueHtml` must already be escaped. */
export function row(label: string, valueHtml: string): string {
  return `<tr><td style="padding:6px 0;color:${COLORS.muted};font-size:14px;vertical-align:top;width:40%">${escapeHtml(label)}</td><td style="padding:6px 0;color:${COLORS.ink};font-size:15px;vertical-align:top">${valueHtml}</td></tr>`;
}

export function table(rows: string[]): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:8px 0 16px">${rows.join("")}</table>`;
}

export function button(label: string, href: string): string {
  return `<p style="margin:20px 0"><a href="${escapeHtml(href)}" style="display:inline-block;background:${COLORS.primary};color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-size:15px;font-weight:600">${escapeHtml(label)}</a></p>`;
}

export function list(itemsHtml: string[]): string {
  return `<ul style="margin:0 0 12px;padding-inline-start:20px;color:${COLORS.ink};font-size:15px;line-height:1.5">${itemsHtml.map((item) => `<li style="margin:0 0 4px">${item}</li>`).join("")}</ul>`;
}

/** The whole document, right to left for Arabic (`dir` on html, body, and the wrapper). */
export function layout(input: {
  locale: "en" | "ar";
  title: string;
  brand: string;
  bodyHtml: string;
  footer: string;
}): string {
  const dir = input.locale === "ar" ? "rtl" : "ltr";
  const align = input.locale === "ar" ? "right" : "left";
  return `<!doctype html><html lang="${input.locale}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(input.title)}</title></head><body dir="${dir}" style="margin:0;padding:0;background:#f5f7f9;font-family:Arial,Helvetica,sans-serif"><div dir="${dir}" style="max-width:560px;margin:0 auto;padding:24px 16px;text-align:${align}"><p style="margin:0 0 16px;color:${COLORS.primary};font-size:20px;font-weight:700">${escapeHtml(input.brand)}</p><div style="background:#ffffff;border:1px solid ${COLORS.line};border-radius:12px;padding:24px">${input.bodyHtml}</div><p style="margin:16px 0 0;color:${COLORS.muted};font-size:12px;line-height:1.5">${escapeHtml(input.footer)}</p></div></body></html>`;
}
