import { useEffect, useRef } from "react";
import L from "leaflet";
import { formatCapitainerieSource } from "../../lib/capitainerieSource";
import { circleOpts, POPUP_OPTS } from "./points";
import { officeHasPhoneOrVhf, officeName, officePhone, officeVhf } from "@/lib/office-contact";

const esc = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const COLOR = "#38bdf8";

/**
 * Harbour-master layer: OSM + SHOM + NOAA, canvas dots, no clustering.
 */
export default function useCapitaineriesLayer({
  mapObj,
  clusterRef,
  markersById,
  capitaineries,
  tRef,
}) {
  const sigRef = useRef("");

  useEffect(() => {
    const cluster = clusterRef.current;
    const map = mapObj.current;
    if (!cluster || !map) return;
    const feats = (capitaineries && capitaineries.features) || [];
    const first = feats[0]?.properties || {};
    const last = feats[feats.length - 1]?.properties || {};
    const withContact = feats.filter((f) => officeHasPhoneOrVhf(f.properties)).length;
    const sig = `${feats.length}:${withContact}:${first.id || ""}:${last.id || ""}`;
    if (sig === sigRef.current) return;
    sigRef.current = sig;
    cluster.clearLayers();
    markersById.current.clear();
    const renderer = cluster._biRenderer;
    const zoom = map.getZoom();

    const markers = feats.map((f) => {
      const [lon, lat] = f.geometry?.coordinates || [0, 0];
      const p = f.properties || {};
      const phone = officePhone(p);
      const vhf = officeVhf(p);
      const hasContact = !!(phone || vhf);
      const m = L.circleMarker(
        [lat, lon],
        circleOpts(COLOR, {
          zoom,
          bump: hasContact ? 0.4 : 0,
          weight: hasContact ? 1.4 : 1,
          fillOpacity: hasContact ? 0.92 : 0.65,
          renderer,
        }),
      );
      m._biBump = hasContact ? 0.4 : 0;
      m.bindPopup(
        () => {
          const t = tRef.current;
          const displayName = officeName(p) ?? t("capitaineriesUnnamed");
          const website = p.website;
          const mapsUrl =
            p.maps_url ||
            `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
              `${p.name || ""} ${lat},${lon}`.trim(),
            )}`;
          const src = formatCapitainerieSource(p.source, t);
          const phoneRow = phone
            ? `<div style="font-size:12px;margin-top:6px;"><span style="color:#64748b;font-family:'JetBrains Mono',monospace;font-size:9px;text-transform:uppercase;letter-spacing:0.08em;">${esc(t("marinasPhone"))}</span>
                <a href="tel:${esc(phone)}" style="color:#38bdf8;text-decoration:none;">${esc(phone)}</a></div>`
            : "";
          const vhfRow = vhf
            ? `<div style="font-size:12px;margin-top:4px;"><span style="color:#64748b;font-family:'JetBrains Mono',monospace;font-size:9px;text-transform:uppercase;letter-spacing:0.08em;">VHF</span>
                <span style="color:#e2e8f0;"> ${esc(vhf)}</span></div>`
            : "";
          const siteRow = website
            ? `<div style="font-size:11px;color:#94a3b8;margin-top:6px;">
                <span style="color:#64748b;font-family:'JetBrains Mono',monospace;font-size:9px;text-transform:uppercase;letter-spacing:0.08em;">${esc(t("marinasWebsite"))}</span>
                <a href="${esc(website)}" target="_blank" rel="noreferrer" style="color:#38bdf8;text-decoration:none;">${esc(
                  String(website)
                    .replace(/^https?:\/\//, "")
                    .slice(0, 42),
                )}</a>
              </div>`
            : "";
          const emailRow = p.email
            ? `<div style="font-size:12px;margin-top:4px;"><span style="color:#64748b;font-family:'JetBrains Mono',monospace;font-size:9px;text-transform:uppercase;letter-spacing:0.08em;">${esc(t("capitainerieEmail"))}</span>
                <a href="mailto:${esc(p.email)}" style="color:#38bdf8;text-decoration:none;">${esc(p.email)}</a></div>`
            : "";
          const hoursRow = p.opening_hours
            ? `<div style="font-size:12px;margin-top:4px;"><span style="color:#64748b;font-family:'JetBrains Mono',monospace;font-size:9px;text-transform:uppercase;letter-spacing:0.08em;">${esc(t("capitainerieOpeningHours"))}</span>
                <span style="color:#e2e8f0;"> ${esc(p.opening_hours)}</span></div>`
            : "";
          const clearanceRow =
            p.has_clearance_desk != null
              ? `<div style="font-size:12px;margin-top:4px;"><span style="color:#64748b;font-family:'JetBrains Mono',monospace;font-size:9px;text-transform:uppercase;letter-spacing:0.08em;">${esc(t("capitainerieHasClearanceDesk"))}</span>
                <span style="color:#e2e8f0;"> ${esc(p.has_clearance_desk ? t("yes") : t("no"))}</span></div>`
              : "";
          const confidenceRow = p.confidence_level
            ? `<div style="font-size:12px;margin-top:4px;"><span style="color:#64748b;font-family:'JetBrains Mono',monospace;font-size:9px;text-transform:uppercase;letter-spacing:0.08em;">${esc(t("capitainerieConfidenceLevel"))}</span>
                <span style="color:#e2e8f0;background:rgba(56,189,248,0.15);padding:1px 6px;border-radius:2px;font-family:'JetBrains Mono',monospace;font-size:9px;">${esc(p.confidence_level)}</span></div>`
            : "";
          const evidenceRow = p.official_evidence
            ? `<div style="font-size:12px;margin-top:4px;"><span style="color:#64748b;font-family:'JetBrains Mono',monospace;font-size:9px;text-transform:uppercase;letter-spacing:0.08em;">${esc(t("capitainerieOfficialEvidence"))}</span>
                ${p.official_evidence.quote ? `<div style="color:#94a3b8;font-size:11px;margin-top:2px;">${esc(p.official_evidence.quote)}</div>` : ""}
                ${p.official_evidence.url ? `<div style="margin-top:2px;"><a href="${esc(p.official_evidence.url)}" target="_blank" rel="noreferrer" style="color:#38bdf8;text-decoration:none;font-size:10px;">${esc(p.official_evidence.url.replace(/^https?:\/\//, "").slice(0, 50))}</a></div>` : ""}
                ${p.official_evidence.act_title ? `<div style="color:#94a3b8;font-size:11px;margin-top:2px;">${esc(t("capitainerieOfficialEvidenceAct"))}: ${esc(p.official_evidence.act_title)}</div>` : ""}
                ${p.official_evidence.verified_at ? `<div style="color:#94a3b8;font-size:11px;margin-top:2px;">${esc(t("capitainerieOfficialEvidenceVerified"))}: ${esc(p.official_evidence.verified_at)}</div>` : ""}
              </div>`
            : "";
          return `<div style="min-width:220px;max-width:300px;" data-testid="capitainerie-popup">
            <div style="font-family:'IBM Plex Sans',sans-serif;font-weight:700;font-size:13px;color:#fff;line-height:1.3;">${esc(displayName)}</div>
            <div style="margin:6px 0;display:flex;gap:5px;flex-wrap:wrap;">
              <span style="font-family:'JetBrains Mono',monospace;font-size:9px;color:#94a3b8;border:1px solid #33415555;padding:2px 6px;border-radius:2px;">${esc(src)}</span>
            </div>
            ${phoneRow}
            ${vhfRow}
            ${emailRow}
            ${hoursRow}
            ${clearanceRow}
            ${confidenceRow}
            ${evidenceRow}
            ${siteRow}
            <div style="margin-top:8px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              <a href="${esc(mapsUrl)}" target="_blank" rel="noreferrer" data-testid="popup-maps-link"
                 style="font-size:10px;font-weight:600;color:#fff;background:rgba(56,189,248,0.18);border:1px solid rgba(56,189,248,0.45);border-radius:2px;padding:3px 10px;text-decoration:none;">
                ${esc(t("marinasGoogleMaps"))}
              </a>
              <span style="font-size:9px;color:#64748b;font-family:'JetBrains Mono',monospace;">${p.osm_id ? "OSM " + esc(p.osm_id) : p.shom_id ? esc(p.shom_id) : ""}</span>
            </div>
          </div>`;
        },
        { ...POPUP_OPTS, maxWidth: 340 },
      );
      markersById.current.set(p.id, m);
      if (p.osm_id) markersById.current.set(p.osm_id, m);
      return m;
    });
    cluster.addLayers(markers);
    // eslint-disable-next-line
  }, [capitaineries]);
}
