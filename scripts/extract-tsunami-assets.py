"""Rebuild public/data/{slab2,etopo} from the original public sources. No synthetic values.

Requires: python3, numpy, netCDF4.
Slab2: download Slab2Distribute_Mar2018.tar.gz from ScienceBase item 5aa1b00ee4b0b1c392e86467
       (sha256 3f53a835bfff6196eb89912deed131855fc525dc5e1332f2c5459b1e3b9f7b1d) and extract it here.
ETOPO 2022: read directly from NOAA NCEI THREDDS OPeNDAP.
"""
import hashlib, json, datetime
import numpy as np, netCDF4 as nc

ETOPO = "https://www.ngdc.noaa.gov/thredds/dodsC/global/ETOPO2022/60s/60s_bed_elev_netcdf/ETOPO_2022_v1_60s_N90W180_bed.nc"
SLAB = "Slab2Distribute_Mar2018/car_slab2_{k}_02.24.18.grd"
SCALE = {"dep": 10, "dip": 100, "str": 100, "unc": 100}
NODATA = -32768

def write_i16(arr, path):
    q = np.round(arr).astype(float)
    q[np.isnan(arr)] = NODATA
    b = q.astype("<i2").tobytes()
    open(path, "wb").write(b)
    return hashlib.sha256(b).hexdigest(), len(b)

def etopo_subset(ds, lat_min, lat_max, lon_min, lon_max, decimate=2):
    lat, lon = ds.variables["lat"][:], ds.variables["lon"][:]
    i0, i1 = int(np.searchsorted(lat, lat_min)), int(np.searchsorted(lat, lat_max))
    j0, j1 = int(np.searchsorted(lon, lon_min)), int(np.searchsorted(lon, lon_max))
    sl = slice(i0, i1 + 1, decimate)
    sj = slice(j0, j1 + 1, decimate)
    z = np.ma.filled(ds.variables["z"][sl, sj].astype(float), np.nan)
    return z, np.array(lat[sl]), np.array(lon[sj])


def etopo_write(out, z, la, lo, region_name):
    sha, n = write_i16(z, out + ".i16")
    meta = {
        "name": f"NOAA ETOPO 2022 (v1) 60 arc-second bedrock elevation — {region_name}",
        "source_url": ETOPO,
        "doi": "10.25921/fd45-gt74",
        "licence": "Public domain (NOAA/NCEI). Cite: NOAA National Centers for Environmental Information. 2022: ETOPO 2022 15 Arc-Second Global Relief Model. doi:10.25921/fd45-gt74",
        "variable": "z (bed elevation, metres, positive up; ocean depth h = -z)",
        "method": "Exact source values, every 2nd sample of the 60 arc-second grid (no interpolation, no smoothing), rounded to integer metres",
        "dtype": "int16 little-endian",
        "nodata": NODATA,
        "order": "row-major, rows south->north (lat ascending), columns west->east",
        "nrows": int(z.shape[0]),
        "ncols": int(z.shape[1]),
        "lat0": float(la[0]),
        "lon0": float(lo[0]),
        "dlat": float(la[1] - la[0]) if len(la) > 1 else 0.03333333333334565,
        "dlon": float(lo[1] - lo[0]) if len(lo) > 1 else 0.03333333333334565,
        "lat_last": float(la[-1]),
        "lon_last": float(lo[-1]),
        "cell_registration": "cell centres as given by source lat/lon vectors",
        "min_m": float(np.nanmin(z)),
        "max_m": float(np.nanmax(z)),
        "sha256": sha,
        "bytes": n,
        "extracted": datetime.datetime.utcnow().strftime("%Y-%m-%d"),
    }
    json.dump(meta, open(out + ".json", "w"), indent=2)
    print("etopo", region_name, z.shape, sha, n, la[0], lo[0])


def etopo_pr_usvi(out="public/data/etopo/etopo2022-pr-usvi-2arcmin"):
    ds = nc.Dataset(ETOPO)
    z, la, lo = etopo_subset(ds, 10.0, 23.0, -72.0, -58.0)
    etopo_write(out, z, la, lo, "Puerto Rico / USVI decimated subset")


def etopo_ny_bight(out="public/data/etopo/etopo2022-ny-bight-2arcmin"):
    ds = nc.Dataset(ETOPO)
    z, la, lo = etopo_subset(ds, 38.0, 42.5, -75.5, -71.0)
    etopo_write(out, z, la, lo, "New York Bight decimated subset")

def slab2(out="public/data/slab2/car_slab2"):
    d0 = nc.Dataset(SLAB.format(k="dep"))
    z = np.ma.filled(d0.variables["z"][:].astype(float), np.nan)
    ii = np.where(np.isfinite(z).any(1))[0]; jj = np.where(np.isfinite(z).any(0))[0]
    for k, s in SCALE.items():
        a = np.ma.filled(nc.Dataset(SLAB.format(k=k)).variables["z"][:].astype(float), np.nan)
        a = a[ii[0]:ii[-1] + 1, jj[0]:jj[-1] + 1] * s
        print(k, write_i16(a, f"{out}_{k}.i16"))

if __name__ == "__main__":
    etopo_pr_usvi()
    try:
        etopo_ny_bight()
    except Exception as exc:
        print("ny_bight_skipped", exc)
    slab2()
