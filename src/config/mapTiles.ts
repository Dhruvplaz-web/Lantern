/**
 * Base-map tile configuration.
 *
 * The app previously loaded tiles straight from mt{0-3}.google.com without a Maps Platform key,
 * which violates Google's terms and can be blocked at any time. The default is now the
 * OpenStreetMap standard tile server with the attribution ODbL requires.
 *
 * OSM's public tile server is meant for light use (https://operations.osmfoundation.org/policies/tiles/).
 * For production traffic set a licensed provider (e.g. MapTiler, Stadia, CARTO with key, or your own
 * Protomaps/PMTiles host) via:
 *   VITE_TILE_URL               e.g. https://api.maptiler.com/maps/streets-v2/256/{z}/{x}/{y}.png?key=YOUR_KEY
 *   VITE_TILE_ATTRIBUTION       the provider's required attribution HTML
 *   VITE_DARK_TILE_URL          optional keyed dark basemap (e.g. CARTO Dark Matter ?key=YOUR_KEY)
 *   VITE_DARK_TILE_ATTRIBUTION  attribution HTML for the dark basemap
 *   VITE_TILE_MAX_ZOOM          optional, defaults to 19
 * Browser tile keys are public by design; restrict them to your domains in the provider console.
 *
 * Unkeyed CARTO basemaps were removed because CARTO now requires an API key and returns HTTP 200
 * "API KEY REQUIRED" watermark images without one. When VITE_DARK_TILE_URL is unset, night mode
 * CSS-darkens the primary street tiles while keeping attribution visible.
 */

export interface BaseTileConfig {
  url: string;
  attribution: string;
  maxZoom: number;
  isCustom: boolean;
}

export const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

const OSM_STANDARD_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

function readEnv(name: string): string {
  const metaEnv = (import.meta as any).env || {};
  const procEnv: Record<string, any> = (globalThis as any).process?.env || {};
  const raw = procEnv[name] !== undefined ? procEnv[name] : metaEnv[name];
  return typeof raw === 'string' ? raw.trim() : '';
}

function isValidTileTemplate(url: string): boolean {
  return Boolean(url && /^https:\/\//i.test(url) && url.includes('{z}') && url.includes('{x}') && url.includes('{y}'));
}

export function getBaseTileConfig(): BaseTileConfig {
  const url = readEnv('VITE_TILE_URL');
  if (isValidTileTemplate(url)) {
    const maxZoomRaw = Number(readEnv('VITE_TILE_MAX_ZOOM'));
    const attribution = readEnv('VITE_TILE_ATTRIBUTION');
    return {
      url,
      // A custom provider almost always serves OSM-derived data; never drop OSM credit silently.
      attribution: attribution || OSM_ATTRIBUTION,
      maxZoom: Number.isFinite(maxZoomRaw) && maxZoomRaw >= 10 && maxZoomRaw <= 22 ? maxZoomRaw : 19,
      isCustom: true
    };
  }
  return { url: OSM_STANDARD_URL, attribution: OSM_ATTRIBUTION, maxZoom: 19, isCustom: false };
}

export const CARTO_ATTRIBUTION =
  OSM_ATTRIBUTION + ' &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener noreferrer">CARTO</a>';

export interface TileSource {
  id: string;
  url: string;
  attribution: string;
  maxZoom: number;
  subdomains?: string;
}

/** Ordered street-map sources (no unkeyed CARTO fallback, which returns watermark tiles). */
export function getStreetTileSources(): TileSource[] {
  const primary = getBaseTileConfig();
  return [
    { id: primary.isCustom ? 'custom' : 'osm', url: primary.url, attribution: primary.attribution, maxZoom: primary.maxZoom }
  ];
}

/** Ordered night-map sources: keyed VITE_DARK_TILE_URL if configured, else CSS-darkened street tiles. */
export function getNightTileSources(): TileSource[] {
  const street = getStreetTileSources();
  const darkUrl = readEnv('VITE_DARK_TILE_URL');
  const darkAttrRaw = readEnv('VITE_DARK_TILE_ATTRIBUTION');
  const maxZoomRaw = Number(readEnv('VITE_TILE_MAX_ZOOM'));
  const maxZoom = Number.isFinite(maxZoomRaw) && maxZoomRaw >= 10 && maxZoomRaw <= 22 ? maxZoomRaw : 19;

  const darkened: TileSource = { ...street[0], id: `${street[0].id}_darkened` };
  if (isValidTileTemplate(darkUrl)) {
    const attribution = darkAttrRaw
      ? (darkAttrRaw.includes('OpenStreetMap') ? darkAttrRaw : `${OSM_ATTRIBUTION} ${darkAttrRaw}`)
      : OSM_ATTRIBUTION;
    return [
      { id: 'custom_dark', url: darkUrl, attribution, maxZoom },
      darkened
    ];
  }
  return [darkened];
}

/**
 * Decides when a tile source has failed badly enough to switch to the next one:
 * at least `minErrors` errors and errors outnumbering successful loads 3:1.
 */
export function shouldFailOver(errors: number, loads: number, minErrors = 8): boolean {
  return errors >= minErrors && errors >= loads * 3;
}
