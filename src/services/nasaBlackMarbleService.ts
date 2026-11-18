/**
 * NASA GIBS Black Marble (VIIRS VNP46A2) Visual Overlay Helper
 * IMPORTANT RESOLUTION LIMIT: Zoom 8 tiles represent ~560 meters per pixel (~500m macro grid).
 * They are suitable ONLY as a macro regional visual overlay, NOT street-level illumination scoring.
 */

export function latLngToTile(lat: number, lng: number, zoom: number = 8): { x: number; y: number; z: number } {
  const x = Math.floor(((lng + 180) / 360) * Math.pow(2, zoom));
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * Math.pow(2, zoom)
  );
  return { x, y, z: zoom };
}

/**
 * Returns the public NASA GIBS Black Marble macro tile URL (~560m/px at zoom 8) for visual map inspection only.
 */
export function getNasaBlackMarbleTileUrl(lat: number, lng: number, zoom: number = 8): string {
  const { x, y, z } = latLngToTile(lat, lng, zoom);
  return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/GoogleMapsCompatible_Level8/${z}/${y}/${x}.png`;
}

/**
 * Honest stub: real per-pixel raster sampling is not implemented client-side, and ~500m satellite pixels
 * cannot distinguish a lit arterial from an unlit alley. Never claims live street-level satellite illumination.
 */
export function getNasaNightRadianceLux(_lat: number, _lng: number): {
  radianceLux: number | null;
  confidence: number;
  isStreetLevel: false;
  resolutionNote: string;
  source: 'unavailable_macro_only';
} {
  return {
    radianceLux: null,
    confidence: 0,
    isStreetLevel: false,
    resolutionNote: 'NASA GIBS Black Marble tiles have ~500m–560m/pixel resolution at zoom 8 and are NOT street-level lighting.',
    source: 'unavailable_macro_only'
  };
}
