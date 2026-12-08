// Pure, deterministic tsunami hazard screening physics. No network or DOM access.
// Scientific inputs are supplied by callers from the real Slab2/ETOPO assets and relays.

export interface Displacement {
  ux: number;
  uy: number;
  uz: number;
}
type Component = (xi: number, eta: number, q: number, dip: number, nu: number) => number;
const atanTerm = (xi: number, eta: number, q: number, r: number) =>
  q === 0 ? 0 : Math.atan((xi * eta) / (q * r));
const radius = (xi: number, eta: number, q: number) => Math.sqrt(xi * xi + eta * eta + q * q);

function i5(
  xi: number,
  eta: number,
  q: number,
  dip: number,
  nu: number,
  r: number,
  db: number,
): number {
  const cos = Math.cos(dip),
    sin = Math.sin(dip),
    x = Math.sqrt(xi * xi + q * q);
  if (Math.abs(cos) > 1e-12) {
    if (xi === 0) return 0;
    return (
      (((1 - 2 * nu) * 2) / cos) *
      Math.atan((eta * (x + q * cos) + x * (r + x) * sin) / (xi * (r + x) * cos))
    );
  }
  return (-(1 - 2 * nu) * xi * sin) / (r + db);
}
function i4(eta: number, q: number, dip: number, nu: number, r: number, db: number): number {
  const cos = Math.cos(dip),
    sin = Math.sin(dip);
  if (Math.abs(cos) > 1e-12)
    return ((1 - 2 * nu) / cos) * (Math.log(r + db) - sin * Math.log(r + eta));
  return (-(1 - 2 * nu) * q) / (r + db);
}
function i3(eta: number, q: number, dip: number, nu: number, r: number): number {
  const cos = Math.cos(dip),
    sin = Math.sin(dip),
    yb = eta * cos + q * sin,
    db = eta * sin - q * cos;
  if (Math.abs(cos) > 1e-12)
    return (
      (1 - 2 * nu) * (yb / (cos * (r + db)) - Math.log(r + eta)) +
      (sin / cos) * i4(eta, q, dip, nu, r, db)
    );
  return ((1 - 2 * nu) / 2) * (eta / (r + db) + (yb * q) / (r + db) ** 2 - Math.log(r + eta));
}
function i2(eta: number, q: number, dip: number, nu: number, r: number): number {
  return (1 - 2 * nu) * -Math.log(r + eta) - i3(eta, q, dip, nu, r);
}
function i1(xi: number, eta: number, q: number, dip: number, nu: number, r: number): number {
  const cos = Math.cos(dip),
    sin = Math.sin(dip),
    db = eta * sin - q * cos;
  if (Math.abs(cos) > 1e-12)
    return ((1 - 2 * nu) * -xi) / (cos * (r + db)) - (sin / cos) * i5(xi, eta, q, dip, nu, r, db);
  return ((-(1 - 2 * nu) / 2) * xi * q) / (r + db) ** 2;
}

const uxSs: Component = (xi, eta, q, dip, nu) => {
  const r = radius(xi, eta, q);
  return (
    (xi * q) / (r * (r + eta)) +
    i1(xi, eta, q, dip, nu, r) * Math.sin(dip) +
    atanTerm(xi, eta, q, r)
  );
};
const uySs: Component = (xi, eta, q, dip, nu) => {
  const r = radius(xi, eta, q),
    cos = Math.cos(dip),
    sin = Math.sin(dip);
  return (
    ((eta * cos + q * sin) * q) / (r * (r + eta)) +
    (q * cos) / (r + eta) +
    i2(eta, q, dip, nu, r) * sin
  );
};
const uzSs: Component = (xi, eta, q, dip, nu) => {
  const r = radius(xi, eta, q),
    cos = Math.cos(dip),
    sin = Math.sin(dip),
    db = eta * sin - q * cos;
  return (db * q) / (r * (r + eta)) + (q * sin) / (r + eta) + i4(eta, q, dip, nu, r, db) * sin;
};
const uxDs: Component = (xi, eta, q, dip, nu) => {
  const r = radius(xi, eta, q);
  return q / r - i3(eta, q, dip, nu, r) * Math.sin(dip) * Math.cos(dip);
};
const uyDs: Component = (xi, eta, q, dip, nu) => {
  const r = radius(xi, eta, q),
    cos = Math.cos(dip),
    sin = Math.sin(dip);
  return (
    ((eta * cos + q * sin) * q) / (r * (r + xi)) -
    i1(xi, eta, q, dip, nu, r) * sin * cos +
    cos * atanTerm(xi, eta, q, r)
  );
};
const uzDs: Component = (xi, eta, q, dip, nu) => {
  const r = radius(xi, eta, q),
    cos = Math.cos(dip),
    sin = Math.sin(dip),
    db = eta * sin - q * cos;
  return (
    (db * q) / (r * (r + xi)) -
    i5(xi, eta, q, dip, nu, r, db) * sin * cos +
    sin * atanTerm(xi, eta, q, r)
  );
};
const uxTf: Component = (xi, eta, q, dip, nu) => {
  const r = radius(xi, eta, q),
    sin = Math.sin(dip);
  return (q * q) / (r * (r + eta)) - i3(eta, q, dip, nu, r) * sin * sin;
};
const uyTf: Component = (xi, eta, q, dip, nu) => {
  const r = radius(xi, eta, q),
    cos = Math.cos(dip),
    sin = Math.sin(dip);
  return (
    (-(eta * sin - q * cos) * q) / (r * (r + xi)) -
    (sin * xi * q) / (r * (r + eta)) -
    i1(xi, eta, q, dip, nu, r) * sin * sin +
    sin * atanTerm(xi, eta, q, r)
  );
};
const uzTf: Component = (xi, eta, q, dip, nu) => {
  const r = radius(xi, eta, q),
    cos = Math.cos(dip),
    sin = Math.sin(dip),
    db = eta * sin - q * cos;
  return (
    ((eta * cos + q * sin) * q) / (r * (r + xi)) +
    (cos * xi * q) / (r * (r + eta)) -
    i5(xi, eta, q, dip, nu, r, db) * sin * sin -
    cos * atanTerm(xi, eta, q, r)
  );
};
function chinnery(
  fn: Component,
  x: number,
  p: number,
  L: number,
  W: number,
  q: number,
  dip: number,
  nu: number,
): number {
  return (
    fn(x, p, q, dip, nu) -
    fn(x, p - W, q, dip, nu) -
    fn(x - L, p, q, dip, nu) +
    fn(x - L, p - W, q, dip, nu)
  );
}

/**
 * Okada (1985), BSSA 75(4), equations 24–29. Distances use one consistent unit;
 * displacements use the slip unit. `depth` is the bottom-edge reference depth d.
 */
export function okada85(
  x: number,
  y: number,
  depth: number,
  dipDeg: number,
  L: number,
  W: number,
  U1: number,
  U2: number,
  U3 = 0,
  nu = 0.25,
): Displacement {
  const values = [x, y, depth, dipDeg, L, W, U1, U2, U3, nu];
  if (
    !values.every(Number.isFinite) ||
    depth <= 0 ||
    L <= 0 ||
    W <= 0 ||
    dipDeg <= 0 ||
    dipDeg > 90 ||
    nu < 0 ||
    nu >= 0.5
  )
    throw new RangeError("Invalid Okada geometry or elastic parameters");
  const dip = (dipDeg * Math.PI) / 180,
    p = y * Math.cos(dip) + depth * Math.sin(dip),
    q = y * Math.sin(dip) - depth * Math.cos(dip);
  const factor = 1 / (2 * Math.PI);
  return {
    ux:
      factor *
      (-U1 * chinnery(uxSs, x, p, L, W, q, dip, nu) -
        U2 * chinnery(uxDs, x, p, L, W, q, dip, nu) +
        U3 * chinnery(uxTf, x, p, L, W, q, dip, nu)),
    uy:
      factor *
      (-U1 * chinnery(uySs, x, p, L, W, q, dip, nu) -
        U2 * chinnery(uyDs, x, p, L, W, q, dip, nu) +
        U3 * chinnery(uyTf, x, p, L, W, q, dip, nu)),
    uz:
      factor *
      (-U1 * chinnery(uzSs, x, p, L, W, q, dip, nu) -
        U2 * chinnery(uzDs, x, p, L, W, q, dip, nu) +
        U3 * chinnery(uzTf, x, p, L, W, q, dip, nu)),
  };
}

// Wells & Coppersmith (1994), reverse-fault subsurface rupture relations.
export const WELLS_COPPERSMITH_1994_REVERSE = {
  lengthIntercept: -2.42,
  lengthSlope: 0.58,
  widthIntercept: -1.61,
  widthSlope: 0.41,
  citation: "Wells & Coppersmith (1994), reverse, subsurface rupture",
} as const;
// Blaser et al. (2010) BSSA 100:2914, as applied by Mulia/Tanioka et al. (2020), PAGEOPH, doi:10.1007/s00024-020-02483-3.
export const BLASER_2010_SUBDUCTION_REVERSE = {
  lengthIntercept: -2.28,
  lengthSlope: 0.55,
  widthIntercept: -1.8,
  widthSlope: 0.45,
  citation: "Blaser et al. (2010), subduction reverse; Mulia/Tanioka et al. (2020)",
} as const;
export const SHEAR_MODULUS_PA = 30e9; // Assumed uniform crustal rigidity μ = 30 GPa.
export const GRAVITY_MPS2 = 9.81;
export const EARTH_RADIUS_KM = 6371.0088;
export const MIN_OCEAN_DEPTH_M = 10;
export const MAX_NEAREST_OCEAN_CELLS = 5;
export const DEFAULT_COASTAL_DEPTH_M = 1; // Coastal reference-depth convention, not measured run-up.
export const MAGNITUDE_BIN_M = 0.1;
export const SCREENING_STRIKE_SAMPLES = 9; // Along-strike samples over [0, L] for the screening peak uplift.
export const SCREENING_DIP_SAMPLES = 121; // Across-strike samples over [-W cos(dip), 2 W cos(dip)].

export type ScalingRelation = "wells-coppersmith" | "blaser";
export function ruptureDimensions(
  Mw: number,
  relation: ScalingRelation,
): { lengthKm: number; widthKm: number } {
  if (!Number.isFinite(Mw)) throw new RangeError("Mw must be finite");
  const c = relation === "blaser" ? BLASER_2010_SUBDUCTION_REVERSE : WELLS_COPPERSMITH_1994_REVERSE;
  return {
    lengthKm: 10 ** (c.lengthIntercept + c.lengthSlope * Mw),
    widthKm: 10 ** (c.widthIntercept + c.widthSlope * Mw),
  };
}
export const seismicMomentNm = (Mw: number) => 10 ** (1.5 * Mw + 9.1);
export function uniformSlipM(Mw: number, lengthKm: number, widthKm: number): number {
  return seismicMomentNm(Mw) / (SHEAR_MODULUS_PA * lengthKm * 1000 * widthKm * 1000);
}

export interface GridSidecar {
  nrows: number;
  ncols: number;
  lat0: number;
  lon0: number;
  dlat: number;
  dlon: number;
  nodata: number;
  [key: string]: unknown;
}
export type BinaryGrid = ArrayBuffer | ArrayBufferView;
export interface EtopoGrid {
  sidecar: GridSidecar;
  elevationM: Float64Array;
}
export interface Slab2Grid {
  sidecar: GridSidecar;
  depthKm: Float64Array;
  dipDeg: Float64Array;
  strikeDeg: Float64Array;
  uncertaintyKm: Float64Array;
}
const sidecar = (value: GridSidecar | string): GridSidecar =>
  typeof value === "string" ? (JSON.parse(value) as GridSidecar) : value;
function readInt16(data: BinaryGrid, spec: GridSidecar, scale: number): Float64Array {
  const count = spec.nrows * spec.ncols;
  const view = ArrayBuffer.isView(data)
    ? new DataView(data.buffer, data.byteOffset, data.byteLength)
    : new DataView(data);
  if (view.byteLength !== count * 2)
    throw new RangeError("Grid byte length does not match its sidecar");
  const values = new Float64Array(count);
  for (let index = 0; index < count; index += 1) {
    const raw = view.getInt16(index * 2, true);
    values[index] = raw === spec.nodata ? Number.NaN : raw / scale;
  }
  return values;
}
function validateSidecar(spec: GridSidecar): void {
  if (
    !Number.isInteger(spec.nrows) ||
    spec.nrows <= 0 ||
    !Number.isInteger(spec.ncols) ||
    spec.ncols <= 0 ||
    ![spec.lat0, spec.lon0, spec.dlat, spec.dlon, spec.nodata].every(Number.isFinite) ||
    spec.dlat <= 0 ||
    spec.dlon <= 0
  )
    throw new RangeError("Invalid grid sidecar");
}
export function loadEtopo(input: { sidecar: GridSidecar | string; data: BinaryGrid }): EtopoGrid {
  const spec = sidecar(input.sidecar);
  validateSidecar(spec);
  return { sidecar: spec, elevationM: readInt16(input.data, spec, 1) };
}
export function loadSlab2(input: {
  sidecar: GridSidecar | string;
  layers: { dep: BinaryGrid; dip: BinaryGrid; str: BinaryGrid; unc: BinaryGrid };
}): Slab2Grid {
  const spec = sidecar(input.sidecar);
  validateSidecar(spec);
  const layerScale = (name: string): number => {
    const layers = spec["layers"];
    if (!layers || typeof layers !== "object") throw new RangeError("Slab2 sidecar lacks layers");
    const layer = (layers as Record<string, unknown>)[name];
    const scale =
      layer && typeof layer === "object" ? (layer as Record<string, unknown>)["scale"] : undefined;
    if (typeof scale !== "number" || !Number.isFinite(scale) || scale <= 0)
      throw new RangeError(`Invalid Slab2 ${name} scale`);
    return scale;
  };
  return {
    sidecar: spec,
    depthKm: readInt16(input.layers.dep, spec, layerScale("dep")),
    dipDeg: readInt16(input.layers.dip, spec, layerScale("dip")),
    strikeDeg: readInt16(input.layers.str, spec, layerScale("str")),
    uncertaintyKm: readInt16(input.layers.unc, spec, layerScale("unc")),
  };
}
function gridIndex(spec: GridSidecar, lat: number, lon: number): number | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const row = Math.round((lat - spec.lat0) / spec.dlat),
    col = Math.round((lon - spec.lon0) / spec.dlon);
  return row >= 0 && row < spec.nrows && col >= 0 && col < spec.ncols
    ? row * spec.ncols + col
    : null;
}
export function sampleEtopoElevation(grid: EtopoGrid, lat: number, lon: number): number | null {
  const index = gridIndex(grid.sidecar, lat, lon);
  if (index == null) return null;
  const value = grid.elevationM[index]!;
  return Number.isFinite(value) ? value : null;
}
export function sampleDepth(grid: EtopoGrid, lat: number, lon: number): number | null {
  const elevation = sampleEtopoElevation(grid, lat, lon);
  return elevation != null && elevation < 0 ? -elevation : null;
}
export function sampleSlab2(
  grid: Slab2Grid,
  lat: number,
  lon: number,
): { depthKm: number; dipDeg: number; strikeDeg: number; uncKm: number } | null {
  const index = gridIndex(grid.sidecar, lat, lon);
  if (index == null) return null;
  const values = [
    grid.depthKm[index]!,
    grid.dipDeg[index]!,
    grid.strikeDeg[index]!,
    grid.uncertaintyKm[index]!,
  ];
  return values.every(Number.isFinite)
    ? { depthKm: values[0]!, dipDeg: values[1]!, strikeDeg: values[2]!, uncKm: values[3]! }
    : null;
}

export interface Fault {
  lat: number;
  lon: number;
  strikeDeg: number;
  dipDeg: number;
  rakeDeg: number;
  centroidDepthKm: number;
  lengthKm: number;
  widthKm: number;
  slipM: number;
  momentNm: number;
  relation: ScalingRelation;
  source: "slab2" | "moment-tensor" | "user-defined";
  selectedNodalPlane?: 1 | 2;
  /** What centroidDepthKm is measured from. Okada assumes the free surface is the seafloor. */
  depthReference: "seafloor" | "as-given";
  /** ETOPO 2022 water depth removed from the Slab2 sea-level depth, when available. */
  waterDepthM: number | null;
  /** Km the centroid was moved down so the rupture top does not rise above the seafloor (0 if none). */
  depthAdjustedKm: number;
}
/**
 * Slab2 depths are referenced to sea level, while Okada's half-space surface is the seafloor.
 * With an ETOPO grid, the local water depth is removed. The rupture top is then kept at or below
 * the seafloor by moving the centroid down; any such shift is reported, never hidden.
 */
function placeCentroid(
  depthKm: number,
  dipDeg: number,
  widthKm: number,
): { centroidDepthKm: number; depthAdjustedKm: number } {
  const halfHeight = (Math.sin((dipDeg * Math.PI) / 180) * widthKm) / 2;
  return depthKm >= halfHeight
    ? { centroidDepthKm: depthKm, depthAdjustedKm: 0 }
    : { centroidDepthKm: halfHeight, depthAdjustedKm: halfHeight - depthKm };
}
export function faultFromSlab2(
  lat: number,
  lon: number,
  Mw: number,
  relation: ScalingRelation,
  slab2: Slab2Grid,
  etopo?: EtopoGrid,
): Fault | null {
  const node = sampleSlab2(slab2, lat, lon);
  if (!node) return null;
  const { lengthKm, widthKm } = ruptureDimensions(Mw, relation);
  const waterDepthM = etopo ? sampleDepth(etopo, lat, lon) : null;
  const belowSurfaceKm = Math.abs(node.depthKm) - (waterDepthM ?? 0) / 1000;
  const placed = placeCentroid(belowSurfaceKm, node.dipDeg, widthKm);
  return {
    lat,
    lon,
    strikeDeg: node.strikeDeg,
    dipDeg: node.dipDeg,
    rakeDeg: 90,
    ...placed,
    lengthKm,
    widthKm,
    slipM: uniformSlipM(Mw, lengthKm, widthKm),
    momentNm: seismicMomentNm(Mw),
    relation,
    source: "slab2",
    depthReference: waterDepthM != null ? "seafloor" : "as-given",
    waterDepthM,
  };
}
export interface CustomGeometry {
  strikeDeg: number;
  dipDeg: number;
  rakeDeg: number;
  depthKm: number;
}
/** User-defined what-if source: depth is the centroid depth below the seafloor, kept so the rupture top is not above it. */
export function faultFromCustom(
  lat: number,
  lon: number,
  Mw: number,
  relation: ScalingRelation,
  geometry: CustomGeometry,
): Fault | null {
  const values = [
    lat,
    lon,
    Mw,
    geometry.strikeDeg,
    geometry.dipDeg,
    geometry.rakeDeg,
    geometry.depthKm,
  ];
  if (
    !values.every(Number.isFinite) ||
    geometry.dipDeg <= 0 ||
    geometry.dipDeg > 90 ||
    geometry.depthKm < 0
  )
    return null;
  const { lengthKm, widthKm } = ruptureDimensions(Mw, relation);
  const placed = placeCentroid(geometry.depthKm, geometry.dipDeg, widthKm);
  return {
    lat,
    lon,
    strikeDeg: geometry.strikeDeg,
    dipDeg: geometry.dipDeg,
    rakeDeg: geometry.rakeDeg,
    ...placed,
    lengthKm,
    widthKm,
    slipM: uniformSlipM(Mw, lengthKm, widthKm),
    momentNm: seismicMomentNm(Mw),
    relation,
    source: "user-defined",
    depthReference: "seafloor",
    waterDepthM: null,
  };
}
export interface MomentTensorDetail {
  lat: number;
  lon: number;
  depthKm: number;
  momentTensor: null | {
    derivedDepthKm: number | null;
    nodalPlanes: [
      { strike: number; dip: number; rake: number },
      { strike: number; dip: number; rake: number },
    ];
  };
}
export function faultFromMomentTensor(
  detail: MomentTensorDetail,
  Mw: number,
  slab2: Slab2Grid,
  relation: ScalingRelation = "blaser",
): Fault | null {
  const slab = sampleSlab2(slab2, detail.lat, detail.lon),
    mt = detail.momentTensor;
  if (!slab || !mt || mt.derivedDepthKm == null) return null;
  const distances = mt.nodalPlanes.map((plane) => Math.abs(plane.dip - slab.dipDeg));
  const selected = (distances[0]! <= distances[1]! ? 0 : 1) as 0 | 1,
    plane = mt.nodalPlanes[selected];
  const { lengthKm, widthKm } = ruptureDimensions(Mw, relation);
  const placed = placeCentroid(mt.derivedDepthKm, plane.dip, widthKm);
  // USGS derived depth is used as published (no water-depth correction).
  return {
    lat: detail.lat,
    lon: detail.lon,
    strikeDeg: plane.strike,
    dipDeg: plane.dip,
    rakeDeg: plane.rake,
    ...placed,
    lengthKm,
    widthKm,
    slipM: uniformSlipM(Mw, lengthKm, widthKm),
    momentNm: seismicMomentNm(Mw),
    relation,
    source: "moment-tensor",
    selectedNodalPlane: selected === 0 ? 1 : 2,
    depthReference: "as-given",
    waterDepthM: null,
  };
}

export interface UpliftGridSpec {
  eastKm: number[];
  northKm: number[];
}
export interface UpliftField extends UpliftGridSpec {
  uz: Float64Array;
  maxUzM: number;
  maxUpliftM: number;
  maxSubsidenceM: number;
  initialAmplitudeM: number;
  assumptions: string[];
}
/** Local tangent-plane Okada evaluation; the fault centroid is east=north=0. */
export function upliftField(fault: Fault, gridSpec: UpliftGridSpec): UpliftField {
  if (!gridSpec.eastKm.length || !gridSpec.northKm.length)
    throw new RangeError("Uplift grid must not be empty");
  const strike = (fault.strikeDeg * Math.PI) / 180,
    dip = (fault.dipDeg * Math.PI) / 180;
  const cosStrike = Math.cos(strike),
    sinStrike = Math.sin(strike),
    cosDip = Math.cos(dip),
    sinDip = Math.sin(dip);
  const bottomDepth = fault.centroidDepthKm + (sinDip * fault.widthKm) / 2;
  const u1 = fault.slipM * Math.cos((fault.rakeDeg * Math.PI) / 180),
    u2 = fault.slipM * Math.sin((fault.rakeDeg * Math.PI) / 180);
  const uz = new Float64Array(gridSpec.eastKm.length * gridSpec.northKm.length);
  let maxUz = Number.NEGATIVE_INFINITY,
    minUz = Number.POSITIVE_INFINITY,
    index = 0;
  for (const north of gridSpec.northKm)
    for (const east of gridSpec.eastKm) {
      // Convert centroid-relative local tangent coordinates to Okada's bottom-edge reference.
      const ec = east + (cosStrike * cosDip * fault.widthKm) / 2;
      const nc = north - (sinStrike * cosDip * fault.widthKm) / 2;
      const x = cosStrike * nc + sinStrike * ec + fault.lengthKm / 2;
      const y = sinStrike * nc - cosStrike * ec + cosDip * fault.widthKm;
      const displacement = okada85(
        x,
        y,
        bottomDepth,
        fault.dipDeg,
        fault.lengthKm,
        fault.widthKm,
        u1,
        u2,
      ).uz;
      uz[index++] = displacement;
      // Points exactly on a surface-breaking trace are singular in Okada; they are skipped, not filled.
      if (Number.isFinite(displacement)) {
        maxUz = Math.max(maxUz, displacement);
        minUz = Math.min(minUz, displacement);
      }
    }
  if (!Number.isFinite(maxUz))
    throw new RangeError("Okada uplift is undefined on every grid point");
  const maxUpliftM = Math.max(0, maxUz),
    maxSubsidenceM = Math.max(0, -minUz);
  return {
    eastKm: gridSpec.eastKm.slice(),
    northKm: gridSpec.northKm.slice(),
    uz,
    maxUzM: maxUz,
    maxUpliftM,
    maxSubsidenceM,
    initialAmplitudeM: maxUpliftM,
    assumptions: [
      "eta0 is the maximum positive Okada vertical surface displacement",
      "no Kajiura filter",
      "no horizontal-displacement contribution",
    ],
  };
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180,
    dLat = (lat2 - lat1) * rad,
    dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}
interface Cell {
  row: number;
  col: number;
  index: number;
}
function nearestOceanCell(grid: EtopoGrid, lat: number, lon: number): Cell | null {
  const spec = grid.sidecar,
    baseRow = Math.round((lat - spec.lat0) / spec.dlat),
    baseCol = Math.round((lon - spec.lon0) / spec.dlon);
  let best: (Cell & { distanceKm: number }) | null = null;
  for (
    let row = baseRow - MAX_NEAREST_OCEAN_CELLS;
    row <= baseRow + MAX_NEAREST_OCEAN_CELLS;
    row += 1
  )
    for (
      let col = baseCol - MAX_NEAREST_OCEAN_CELLS;
      col <= baseCol + MAX_NEAREST_OCEAN_CELLS;
      col += 1
    ) {
      if (
        row < 0 ||
        row >= spec.nrows ||
        col < 0 ||
        col >= spec.ncols ||
        Math.max(Math.abs(row - baseRow), Math.abs(col - baseCol)) > MAX_NEAREST_OCEAN_CELLS
      )
        continue;
      const index = row * spec.ncols + col,
        depth = -grid.elevationM[index]!;
      if (!Number.isFinite(depth) || depth <= MIN_OCEAN_DEPTH_M) continue;
      const cellLat = spec.lat0 + row * spec.dlat,
        cellLon = spec.lon0 + col * spec.dlon,
        distanceKm = haversineKm(lat, lon, cellLat, cellLon);
      if (!best || distanceKm < best.distanceKm) best = { row, col, index, distanceKm };
    }
  return best ? { row: best.row, col: best.col, index: best.index } : null;
}
interface HeapEntry {
  index: number;
  seconds: number;
}
class MinHeap {
  private values: HeapEntry[] = [];
  get size() {
    return this.values.length;
  }
  push(entry: HeapEntry): void {
    this.values.push(entry);
    let index = this.values.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (this.values[parent]!.seconds <= entry.seconds) break;
      this.values[index] = this.values[parent]!;
      index = parent;
    }
    this.values[index] = entry;
  }
  pop(): HeapEntry | undefined {
    const first = this.values[0],
      last = this.values.pop();
    if (!first) return undefined;
    if (last && this.values.length) {
      let index = 0;
      while (true) {
        const left = index * 2 + 1,
          right = left + 1;
        if (left >= this.values.length) break;
        const child =
          right < this.values.length && this.values[right]!.seconds < this.values[left]!.seconds
            ? right
            : left;
        if (this.values[child]!.seconds >= last.seconds) break;
        this.values[index] = this.values[child]!;
        index = child;
      }
      this.values[index] = last;
    }
    return first;
  }
}
export interface GeoPoint {
  lat: number;
  lon: number;
}
/** Eight-neighbour Dijkstra with depth-dependent shallow-water speed; returns minutes. */
export function travelTimeMinutes(
  etopoGrid: EtopoGrid,
  source: GeoPoint,
  targets: GeoPoint[],
): (number | null)[] {
  const start = nearestOceanCell(etopoGrid, source.lat, source.lon);
  if (!start) return targets.map(() => null);
  const spec = etopoGrid.sidecar,
    count = spec.nrows * spec.ncols,
    times = new Float64Array(count);
  times.fill(Number.POSITIVE_INFINITY);
  const visited = new Uint8Array(count),
    heap = new MinHeap();
  times[start.index] = 0;
  heap.push({ index: start.index, seconds: 0 });
  const directions = [-1, 0, 1];
  while (heap.size) {
    const current = heap.pop()!;
    if (visited[current.index] || current.seconds !== times[current.index]) continue;
    visited[current.index] = 1;
    const row = Math.floor(current.index / spec.ncols),
      col = current.index % spec.ncols;
    const lat1 = spec.lat0 + row * spec.dlat,
      lon1 = spec.lon0 + col * spec.dlon,
      h1 = -etopoGrid.elevationM[current.index]!;
    for (const dr of directions)
      for (const dc of directions) {
        if (dr === 0 && dc === 0) continue;
        const nr = row + dr,
          nc = col + dc;
        if (nr < 0 || nr >= spec.nrows || nc < 0 || nc >= spec.ncols) continue;
        const next = nr * spec.ncols + nc,
          h2 = -etopoGrid.elevationM[next]!;
        if (visited[next] || !Number.isFinite(h2) || h2 <= MIN_OCEAN_DEPTH_M) continue;
        const distanceM =
          haversineKm(lat1, lon1, spec.lat0 + nr * spec.dlat, spec.lon0 + nc * spec.dlon) * 1000;
        const seconds = current.seconds + distanceM / Math.sqrt((GRAVITY_MPS2 * (h1 + h2)) / 2);
        if (seconds < times[next]!) {
          times[next] = seconds;
          heap.push({ index: next, seconds });
        }
      }
  }
  return targets.map((target) => {
    const cell = nearestOceanCell(etopoGrid, target.lat, target.lon);
    if (!cell) return null;
    const seconds = times[cell.index]!;
    return Number.isFinite(seconds) ? seconds / 60 : null;
  });
}

export const greenAmplify = (eta: number, hFrom: number, hTo: number) => {
  if (hFrom <= 0 || hTo <= 0) throw new RangeError("Green depths must be positive");
  return eta * (hFrom / hTo) ** 0.25;
};
export const spread = (r: number, L: number) => {
  if (r < 0 || L <= 0) throw new RangeError("Invalid spreading geometry");
  return r > L / 2 ? Math.sqrt(L / 2 / r) : 1;
};

export interface GrFit {
  b: number | null;
  bStdErr: number | null;
  aAnnual: number | null;
  n: number;
  years: number | null;
}
/** Aki (1965) maximum likelihood with Utsu's binned-magnitude correction. */
export function grFit(mags: number[], Mc: number, dM = MAGNITUDE_BIN_M, years?: number): GrFit {
  const selected = mags.filter((mag) => Number.isFinite(mag) && mag >= Mc),
    n = selected.length;
  const duration = years != null && Number.isFinite(years) && years > 0 ? years : null;
  if (!n || dM <= 0) return { b: null, bStdErr: null, aAnnual: null, n, years: duration };
  const mean = selected.reduce((sum, mag) => sum + mag, 0) / n;
  const b = Math.log10(Math.E) / (mean - (Mc - dM / 2));
  if (!Number.isFinite(b) || b <= 0)
    return { b: null, bStdErr: null, aAnnual: null, n, years: duration };
  return {
    b,
    bStdErr: b / Math.sqrt(n),
    aAnnual: duration == null ? null : n / duration,
    n,
    years: duration,
  };
}
export function catalogueMmax(mags: number[]): number | null {
  const finite = mags.filter(Number.isFinite);
  return finite.length ? Math.max(...finite) : null;
}
export const exceedanceProbability = (annualRate: number, years: number) =>
  1 - Math.exp(-annualRate * years);

export interface ScreeningCatalogue {
  events: { mag: number }[];
  bbox: { minLat: number; maxLat: number; minLon: number; maxLon: number };
  years: number;
}
export interface ScreeningInput {
  site: GeoPoint;
  catalogue: ScreeningCatalogue;
  slab2: Slab2Grid;
  etopo: EtopoGrid;
  Mc: number;
  Mmax?: number;
  years?: number[];
  thresholds?: number[];
  relation: ScalingRelation;
  sourceStep?: number;
  hCoast?: number;
}
export interface ScreeningPoint {
  years: number;
  thresholdM: number;
  annualRate: number;
  probability: number;
}
export interface ScreeningResult {
  curve: ScreeningPoint[];
  assumptions: { id: string; value: string | number | string[] }[];
  sourceCount: number;
  evaluatedSourceMagnitudes: number;
  skippedNoData: number;
}
/**
 * Peak initial amplitude for screening, evaluated directly in Okada's fault-aligned frame:
 * SCREENING_STRIKE_SAMPLES points along strike over [0, L] and SCREENING_DIP_SAMPLES points
 * across strike over [-W cosδ, 2 W cosδ], plus points approaching the up-dip edge. A dense across-strike profile is needed because the
 * peak sits just above the up-dip edge and becomes sharp when that edge reaches the seafloor.
 */
export function peakUpliftM(fault: Fault): number {
  const dip = (fault.dipDeg * Math.PI) / 180,
    horizontalWidth = fault.widthKm * Math.cos(dip);
  const bottomDepth = fault.centroidDepthKm + (Math.sin(dip) * fault.widthKm) / 2;
  const u1 = fault.slipM * Math.cos((fault.rakeDeg * Math.PI) / 180),
    u2 = fault.slipM * Math.sin((fault.rakeDeg * Math.PI) / 180);
  // Uniform profile plus points approaching the up-dip edge (y = W cosδ) from the hanging wall.
  const ys = Array.from(
    { length: SCREENING_DIP_SAMPLES },
    (_, j) => -horizontalWidth + (3 * horizontalWidth * j) / (SCREENING_DIP_SAMPLES - 1),
  );
  for (let k = 2; k <= 5; k += 1) ys.push(horizontalWidth * (1 - 10 ** -k));
  // Pure dip-slip on a uniform-slip rectangle gives uz(x) = uz(L - x), so half the strike range is enough.
  const pureDipSlip = Math.abs(u1) < 1e-12 * Math.abs(fault.slipM);
  const xs = Array.from(
    { length: SCREENING_STRIKE_SAMPLES },
    (_, i) => (fault.lengthKm * i) / (SCREENING_STRIKE_SAMPLES - 1),
  ).filter((x) => !pureDipSlip || x <= fault.lengthKm / 2 + 1e-9);
  let peak = Number.NEGATIVE_INFINITY;
  for (const x of xs) {
    for (const y of ys) {
      const uz = okada85(x, y, bottomDepth, fault.dipDeg, fault.lengthKm, fault.widthKm, u1, u2).uz;
      if (Number.isFinite(uz) && uz > peak) peak = uz;
    }
  }
  if (!Number.isFinite(peak)) throw new RangeError("Okada uplift is undefined on every sample");
  return Math.max(0, peak);
}
/** First-order screening only; not a full probabilistic tsunami hazard analysis. */
export function screeningHazard(input: ScreeningInput): ScreeningResult {
  const periods = input.years ?? [50, 100],
    thresholds = input.thresholds ?? [0.1, 0.3, 0.5, 1, 2, 3, 5];
  const k = input.sourceStep ?? 4,
    hCoast = input.hCoast ?? DEFAULT_COASTAL_DEPTH_M;
  if (!Number.isInteger(k) || k < 1 || hCoast <= 0 || input.catalogue.years <= 0)
    throw new RangeError("Invalid screening parameters");
  const mags = input.catalogue.events.map((event) => event.mag),
    observedMax = catalogueMmax(mags),
    Mmax = input.Mmax ?? observedMax;
  const fit = grFit(mags, input.Mc, MAGNITUDE_BIN_M, input.catalogue.years);
  const sources: { lat: number; lon: number }[] = [];
  const spec = input.slab2.sidecar;
  let candidate = 0;
  for (let row = 0; row < spec.nrows; row += 1)
    for (let col = 0; col < spec.ncols; col += 1) {
      const lat = spec.lat0 + row * spec.dlat,
        lon = spec.lon0 + col * spec.dlon,
        index = row * spec.ncols + col,
        depth = input.slab2.depthKm[index]!;
      if (
        lat < input.catalogue.bbox.minLat ||
        lat > input.catalogue.bbox.maxLat ||
        lon < input.catalogue.bbox.minLon ||
        lon > input.catalogue.bbox.maxLon ||
        !Number.isFinite(depth) ||
        Math.abs(depth) > 50
      )
        continue;
      if (candidate++ % k === 0 && sampleSlab2(input.slab2, lat, lon)) sources.push({ lat, lon });
    }
  const assumptions: ScreeningResult["assumptions"] = [
    { id: "Mc", value: input.Mc },
    { id: "Mmax", value: Mmax ?? "no data" },
    { id: "b", value: fit.b ?? "no data" },
    { id: "rigidityPa", value: SHEAR_MODULUS_PA },
    { id: "scalingRelation", value: input.relation },
    { id: "hCoastM", value: hCoast },
    { id: "sourceSpacing", value: `every ${k} eligible Slab2 nodes` },
    { id: "magnitudeBin", value: MAGNITUDE_BIN_M },
    { id: "rateDistribution", value: "uniform over selected sources" },
    {
      id: "uplift",
      value: [
        `maximum positive Okada uz on ${SCREENING_STRIKE_SAMPLES} along-strike x ${SCREENING_DIP_SAMPLES} across-strike fault-aligned samples`,
        "Slab2 sea-level depth minus ETOPO 2022 water depth (Okada surface = seafloor)",
        "rupture top kept at or below the seafloor",
        "no Kajiura filter",
        "no horizontal-displacement contribution",
      ],
    },
    {
      id: "propagation",
      value:
        "cylindrical spreading and Green law only; no travel-time or coastal amplification model beyond hCoast",
    },
    { id: "limitations", value: ["not a full PTHA", "not an official warning", "not run-up"] },
  ];
  const empty = {
    curve: [],
    assumptions,
    sourceCount: sources.length,
    evaluatedSourceMagnitudes: 0,
    skippedNoData: 0,
  };
  if (Mmax == null || Mmax < input.Mc || fit.b == null || fit.aAnnual == null || !sources.length)
    return empty;
  const annualRates = thresholds.map(() => 0);
  let evaluatedSourceMagnitudes = 0,
    skippedNoData = 0;
  const rateAt = (magnitude: number) =>
    magnitude > Mmax ? 0 : fit.aAnnual! * 10 ** (-fit.b! * (magnitude - input.Mc));
  for (const source of sources) {
    const sourceDepthM = sampleDepth(input.etopo, source.lat, source.lon);
    if (sourceDepthM == null) {
      skippedNoData += 1;
      continue;
    }
    const distanceKm = haversineKm(source.lat, source.lon, input.site.lat, input.site.lon);
    for (let magnitude = input.Mc; magnitude <= Mmax + 1e-9; magnitude += MAGNITUDE_BIN_M) {
      const Mw = Number(magnitude.toFixed(10)),
        incrementalRate = Math.max(0, rateAt(Mw) - rateAt(Mw + MAGNITUDE_BIN_M)) / sources.length;
      if (incrementalRate === 0) continue;
      const fault = faultFromSlab2(
        source.lat,
        source.lon,
        Mw,
        input.relation,
        input.slab2,
        input.etopo,
      );
      if (!fault) {
        skippedNoData += 1;
        continue;
      }
      const eta0 = peakUpliftM(fault);
      const amplitude =
        spread(distanceKm, fault.lengthKm) * greenAmplify(eta0, sourceDepthM, hCoast);
      evaluatedSourceMagnitudes += 1;
      thresholds.forEach((threshold, index) => {
        if (amplitude > threshold) annualRates[index]! += incrementalRate;
      });
    }
  }
  const curve = periods.flatMap((years) =>
    thresholds.map((thresholdM, index) => {
      const annualRate = annualRates[index]!;
      return {
        years,
        thresholdM,
        annualRate,
        probability: exceedanceProbability(annualRate, years),
      };
    }),
  );
  return {
    curve,
    assumptions,
    sourceCount: sources.length,
    evaluatedSourceMagnitudes,
    skippedNoData,
  };
}
