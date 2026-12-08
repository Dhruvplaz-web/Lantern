export class CityRouteError extends Error {
  constructor(message: string, readonly code: 'no_road_near_start' | 'no_road_near_end' | 'no_path') {
    super(message);
  }
}
