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

def etopo(out="public/data/etopo/etopo2022-pr-usvi-2arcmin"):
    ds = nc.Dataset(ETOPO)
    lat, lon = ds.variables["lat"][:], ds.variables["lon"][:]
    i0, i1 = int(np.searchsorted(lat, 10.0)), int(np.searchsorted(lat, 23.0))
    j0, j1 = int(np.searchsorted(lon, -72.0)), int(np.searchsorted(lon, -58.0))
    z = np.ma.filled(ds.variables["z"][i0:i1 + 1:2, j0:j1 + 1:2].astype(float), np.nan)
    la, lo = np.array(lat[i0:i1 + 1:2]), np.array(lon[j0:j1 + 1:2])
    sha, n = write_i16(z, out + ".i16")
    print("etopo", z.shape, sha, n, la[0], lo[0])

def slab2(out="public/data/slab2/car_slab2"):
    d0 = nc.Dataset(SLAB.format(k="dep"))
    z = np.ma.filled(d0.variables["z"][:].astype(float), np.nan)
    ii = np.where(np.isfinite(z).any(1))[0]; jj = np.where(np.isfinite(z).any(0))[0]
    for k, s in SCALE.items():
        a = np.ma.filled(nc.Dataset(SLAB.format(k=k)).variables["z"][:].astype(float), np.nan)
        a = a[ii[0]:ii[-1] + 1, jj[0]:jj[-1] + 1] * s
        print(k, write_i16(a, f"{out}_{k}.i16"))

if __name__ == "__main__":
    etopo(); slab2()
