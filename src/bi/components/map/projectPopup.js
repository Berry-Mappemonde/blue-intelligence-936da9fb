import { escH } from "./constants";
import { resolveProjectPhotoUrl, safeHttpUrl } from "../../lib/projectPhoto";

/**
 * Photo markup for a project popup, or "" when the record has no usable photo.
 * The photo comes only from the URL already in the project record.
 */
export function projectPhotoHtml(p) {
  const photoUrl = resolveProjectPhotoUrl(p);
  if (!photoUrl) return "";
  return `<img src="${escH(photoUrl)}" referrerpolicy="no-referrer" loading="lazy" alt="${escH(p?.title)}" style="width:100%;max-height:132px;object-fit:cover;border-radius:4px;margin-bottom:8px;display:block;" onerror="this.style.display='none'" />`;
}

/**
 * Popup HTML for one project. Every record value is escaped, and the project
 * link is shown only when the record's URL is http(s).
 */
export function projectPopupHtml(p, t, col) {
  const colour = escH(col);
  const snapped = p.snapped
    ? `<span style="font-family:'JetBrains Mono',monospace;font-size:9px;color:#fbbf24;border:1px solid #fbbf2455;padding:1px 5px;border-radius:2px;margin-left:6px;">${escH(t("snappedBadge"))}</span>`
    : "";
  const cat = p.category_group
    ? `<span style="font-family:'JetBrains Mono',monospace;font-size:9px;color:${colour};border:1px solid ${colour}55;padding:1px 5px;border-radius:2px;">${escH(t("cat_" + p.category_group))}</span>`
    : "";
  const href = safeHttpUrl(p.url);
  const link = href
    ? `<a href="${escH(href)}" target="_blank" rel="noreferrer" style="font-size:11px;color:#00f0ff;font-weight:600;text-decoration:none;">${escH(t("viewProject"))} →</a>`
    : "";
  return `
          <div style="min-width:220px;max-width:270px;">
            ${projectPhotoHtml(p)}
            <div style="font-family:'IBM Plex Sans',sans-serif;font-weight:700;font-size:13px;color:#fff;line-height:1.3;">${escH(p.title)}</div>
            <div style="font-family:'JetBrains Mono',monospace;font-size:10px;color:#c084fc;margin:4px 0;">${escH(p.funder)}${snapped}</div>
            <div style="margin:2px 0 6px;">${cat}</div>
            <div style="font-size:11px;color:#94a3b8;line-height:1.45;margin-bottom:6px;">${escH(p.description)}</div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:5px;flex-wrap:wrap;">
              ${link}
              ${p.s_ocean != null ? `<span style="font-size:10px;color:#39ff14;">${escH(t("oceanScore"))} ${escH(p.s_ocean)}</span>` : ""}
            </div>
          </div>
        `;
}
