declare module 'd3-geo' {
  export interface GeoProjection {
    fitSize(size: [number, number], object: unknown): this;
  }
  export interface GeoPath {
    (object: unknown): string | null;
  }
  export function geoNaturalEarth1(): GeoProjection;
  export function geoPath(projection?: GeoProjection): GeoPath;
}

declare module 'topojson-client' {
  export function feature<T = unknown>(topology: unknown, object: unknown): T;
}

declare module 'world-atlas/countries-110m.json' {
  interface TopoGeometry {
    type: string;
    id?: string;
    properties?: { name?: string };
  }
  const topology: {
    type: 'Topology';
    objects: {
      countries: {
        type: 'GeometryCollection';
        geometries: TopoGeometry[];
      };
    };
  };
  export default topology;
}
