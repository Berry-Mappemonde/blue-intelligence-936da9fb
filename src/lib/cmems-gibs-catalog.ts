export const TRANSPARENT_1X1_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

export interface EoWmtsLayerSpec {
  id: string;
  provider: "cmems" | "nasa-gibs";
  labelEn: string;
  labelFr: string;
  urlTemplate: string;
  maxNativeZoom: number;
  maxZoom: number;
  opacity: number;
  attribution: string;
  notForNavigation: boolean;
  observationDateUtc: string | null;
}

export function defaultGibsUtcDate(now: Date = new Date()): string {
  const yesterday = new Date(now.getTime() - 86_400_000);
  return yesterday.toISOString().slice(0, 10);
}

function cmemsTileTemplate(layerPath: string, style?: string): string {
  const base =
    "https://wmts.marine.copernicus.eu/teroWmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0" +
    `&LAYER=${encodeURIComponent(layerPath)}` +
    `&TILEMATRIXSET=EPSG%3A3857&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image%2Fpng`;
  return style ? `${base}&STYLE=${encodeURIComponent(style)}` : base;
}

function gibsTileTemplate(
  layer: string,
  dateUtc: string,
  matrixSet: string,
  ext: "png" | "jpg",
): string {
  return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${layer}/default/${dateUtc}/${matrixSet}/{z}/{y}/{x}.${ext}`;
}

export function buildEoWmtsCatalog(dateUtc: string = defaultGibsUtcDate()): EoWmtsLayerSpec[] {
  const cmemsCredit = "Generated using E.U. Copernicus Marine Service Information";
  const gibsCredit = "Imagery provided by services from NASA's Global Imagery Browse Services (GIBS)";

  return [
    {
      id: "cmems-sdb-100m",
      provider: "cmems",
      labelEn: "Coastal Bathymetry SDB 100 m (indicative)",
      labelFr: "Bathymetrie cotiere SDB 100 m (indicative)",
      urlTemplate: cmemsTileTemplate(
        "BATHYMETRY_GLO_PHY_COASTAL_L4_MY_016_001/cmems_obs-sdb_glo_phy_comp_my_100m-l4-s2_static/elevation",
      ),
      maxNativeZoom: 14,
      maxZoom: 19,
      opacity: 0.72,
      attribution: cmemsCredit,
      notForNavigation: true,
      observationDateUtc: null,
    },
    {
      id: "cmems-currents",
      provider: "cmems",
      labelEn: "Surface Currents (CMEMS 1/12 deg)",
      labelFr: "Courants de surface (CMEMS 1/12 deg)",
      urlTemplate: cmemsTileTemplate(
        "GLOBAL_ANALYSISFORECAST_PHY_001_024/cmems_mod_glo_phy-cur_anfc_0.083deg_PT6H-i/sea_water_velocity",
        "vectorStyle:solidAndVector",
      ),
      maxNativeZoom: 9,
      maxZoom: 19,
      opacity: 0.75,
      attribution: cmemsCredit,
      notForNavigation: true,
      observationDateUtc: dateUtc,
    },
    {
      id: "cmems-waves",
      provider: "cmems",
      labelEn: "Significant Wave Height Hs (CMEMS)",
      labelFr: "Hauteur significative des vagues Hs (CMEMS)",
      urlTemplate: cmemsTileTemplate(
        "GLOBAL_ANALYSISFORECAST_WAV_001_027/cmems_mod_glo_wav_anfc_0.083deg_PT3H-i/VHM0",
      ),
      maxNativeZoom: 9,
      maxZoom: 19,
      opacity: 0.65,
      attribution: cmemsCredit,
      notForNavigation: true,
      observationDateUtc: dateUtc,
    },
    {
      id: "cmems-oxygen",
      provider: "cmems",
      labelEn: "Dissolved Oxygen (CMEMS BGC)",
      labelFr: "Oxygene dissous (CMEMS BGC)",
      urlTemplate: cmemsTileTemplate(
        "GLOBAL_ANALYSISFORECAST_BGC_001_028/cmems_mod_glo_bgc-bio_anfc_0.25deg_P1D-m/o2",
      ),
      maxNativeZoom: 8,
      maxZoom: 19,
      opacity: 0.65,
      attribution: cmemsCredit,
      notForNavigation: true,
      observationDateUtc: dateUtc,
    },
    {
      id: "gibs-viirs-truecolor",
      provider: "nasa-gibs",
      labelEn: `VIIRS True Color (${dateUtc} UTC)`,
      labelFr: `VIIRS Vraies couleurs (${dateUtc} UTC)`,
      urlTemplate: gibsTileTemplate(
        "VIIRS_SNPP_CorrectedReflectance_TrueColor",
        dateUtc,
        "GoogleMapsCompatible_Level9",
        "jpg",
      ),
      maxNativeZoom: 9,
      maxZoom: 19,
      opacity: 0.78,
      attribution: gibsCredit,
      notForNavigation: true,
      observationDateUtc: dateUtc,
    },
    {
      id: "gibs-imerg-precip",
      provider: "nasa-gibs",
      labelEn: `GPM IMERG Precipitation Rate (${dateUtc} UTC)`,
      labelFr: `Taux de pluie GPM IMERG (${dateUtc} UTC)`,
      urlTemplate: gibsTileTemplate(
        "IMERG_Precipitation_Rate",
        dateUtc,
        "GoogleMapsCompatible_Level6",
        "png",
      ),
      maxNativeZoom: 6,
      maxZoom: 19,
      opacity: 0.7,
      attribution: gibsCredit,
      notForNavigation: true,
      observationDateUtc: dateUtc,
    },
    {
      id: "gibs-mur-sst",
      provider: "nasa-gibs",
      labelEn: `GHRSST MUR 1 km SST (${dateUtc} UTC)`,
      labelFr: `SST haute resolution 1 km MUR (${dateUtc} UTC)`,
      urlTemplate: gibsTileTemplate(
        "GHRSST_L4_MUR_Sea_Surface_Temperature",
        dateUtc,
        "GoogleMapsCompatible_Level7",
        "png",
      ),
      maxNativeZoom: 7,
      maxZoom: 19,
      opacity: 0.7,
      attribution: gibsCredit,
      notForNavigation: true,
      observationDateUtc: dateUtc,
    },
    {
      id: "gibs-black-marble",
      provider: "nasa-gibs",
      labelEn: `VIIRS Night Lights (${dateUtc} UTC)`,
      labelFr: `Lumieres nocturnes portuaires VIIRS (${dateUtc} UTC)`,
      urlTemplate: gibsTileTemplate(
        "VIIRS_SNPP_DayNightBand_At_Sensor_Radiance",
        dateUtc,
        "GoogleMapsCompatible_Level8",
        "png",
      ),
      maxNativeZoom: 8,
      maxZoom: 19,
      opacity: 0.8,
      attribution: gibsCredit,
      notForNavigation: true,
      observationDateUtc: dateUtc,
    },
  ];
}
