/**
 * Provider settings. Entur asks every client to identify itself with an ET-Client-Name header of the form
 * "<company>-<application>"; set VITE_ENTUR_CLIENT_NAME (in .env.local or the hosting settings) to your own.
 */
export const config = {
  enturUrl: 'https://api.entur.io/journey-planner/v3/graphql',
  geocoderUrl: 'https://api.entur.io/geocoder/v1',
  enturClientName: import.meta.env.VITE_ENTUR_CLIENT_NAME || 'private-pendeltog',
  /** api.met.no by default; a caching proxy with the same paths can be used instead. */
  metBaseUrl: (import.meta.env.VITE_MET_BASE_URL || 'https://api.met.no').replace(/\/+$/, ''),
};
