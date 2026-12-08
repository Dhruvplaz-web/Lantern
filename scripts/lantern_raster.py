"""
Lantern simple raster (.lsr): a north-up grid of uint16 values over a lat/lon box, used to carry
satellite night light (NASA Black Marble) and built-up area (EU GHSL) into the road builder
without needing GDAL.

Layout: b"LSR1" | uint32 header length | JSON header | width*height uint16 (row 0 = north).
Header: west, north, cellDeg, width, height, nodata, scale (value = stored / scale), source, date.
"""
import json
import mmap
import struct
import sys
from array import array
from typing import Iterable, Optional


def write_lsr(path: str, meta: dict, values: Iterable[int]):
    data = array("H", values)
    if len(data) != meta["width"] * meta["height"]:
        raise ValueError("value count does not match width x height")
    if sys.byteorder != "little":
        data.byteswap()
    header = json.dumps(meta, separators=(",", ":")).encode("utf-8")
    header += b" " * ((4 - len(header) % 4) % 4)
    with open(path, "wb") as f:
        f.write(b"LSR1")
        f.write(struct.pack("<I", len(header)))
        f.write(header)
        f.write(data.tobytes())


class Raster:
    """Read-only access by coordinates (memory-mapped, so big rasters are fine)."""

    def __init__(self, path: str):
        self._f = open(path, "rb")
        self._m = mmap.mmap(self._f.fileno(), 0, access=mmap.ACCESS_READ)
        if self._m[:4] != b"LSR1":
            raise ValueError(f"{path} is not a Lantern raster")
        (n,) = struct.unpack_from("<I", self._m, 4)
        self.meta = json.loads(self._m[8:8 + n].decode("utf-8"))
        self._base = 8 + n
        self.west = float(self.meta["west"])
        self.north = float(self.meta["north"])
        self.cell = float(self.meta["cellDeg"])
        self.width = int(self.meta["width"])
        self.height = int(self.meta["height"])
        self.nodata = int(self.meta.get("nodata", 65535))
        self.scale = float(self.meta.get("scale", 1.0))

    def value(self, lat: float, lon: float) -> Optional[float]:
        col = int((lon - self.west) / self.cell)
        row = int((self.north - lat) / self.cell)
        if col < 0 or row < 0 or col >= self.width or row >= self.height:
            return None
        (v,) = struct.unpack_from("<H", self._m, self._base + 2 * (row * self.width + col))
        return None if v == self.nodata else v / self.scale

    def close(self):
        self._m.close()
        self._f.close()
