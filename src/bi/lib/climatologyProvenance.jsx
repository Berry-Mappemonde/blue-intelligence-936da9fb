export function productProvenance(meta, key) {
  const productKey =
    key === "cyclones"
      ? "cyclone"
      : key === "wind" && meta?.snapshot?.wind_stat === "average"
        ? "wind_average"
        : key;
  const product = meta?.products?.[productKey] || {};
  return {
    period: product.period || meta?.periods?.[productKey] || null,
    source: product.provenance || meta?.provenance?.[productKey] || null,
    sourceId: product.source_id || null,
    doi: product.doi || meta?.doi?.[productKey] || null,
  };
}
