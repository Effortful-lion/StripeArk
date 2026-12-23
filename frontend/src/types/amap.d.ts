export interface AMapSecurityConfig {
  securityJsCode?: string;
  serviceHost?: string;
}

declare global {
  interface Window {
    _AMapSecurityConfig?: AMapSecurityConfig;
    AMap?: AMapSDK;
  }
}

export interface AMapPixelInstance {
  x?: number;
  y?: number;
}

export interface AMapMarkerInstance {
  setContent: (html: string) => void;
  setzIndex: (z: number) => void;
  getPosition: () => unknown;
  on: (event: string, handler: () => void) => void;
}

export interface AMapPolylineInstance {
  setOptions: (opts: Record<string, unknown>) => void;
}

export interface AMapInfoWindowInstance {
  setContent: (html: string) => void;
  open: (map: AMapMapInstance, pos: [number, number]) => void;
  close: () => void;
}

export interface AMapMapInstance {
  add: (overlays: unknown | unknown[]) => void;
  remove: (overlays: unknown | unknown[]) => void;
  clearMap: () => void;
  setFitView: (
    overlays?: unknown[],
    immediately?: boolean,
    avoid?: [number, number, number, number],
    maxZoom?: number
  ) => void;
  setZoomAndCenter: (zoom: number, center: [number, number], immediately?: boolean) => void;
  panTo: (center: [number, number]) => void;
  setPitch?: (pitch: number) => void;
  getPitch?: () => number;
  setZoom?: (zoom: number) => void;
  resize?: () => void;
  addControl: (control: unknown) => void;
  on: (event: string, handler: () => void) => void;
  destroy: () => void;
}

export interface AMapSDK {
  Map: new (container: HTMLElement | string, opts: Record<string, unknown>) => AMapMapInstance;
  Marker: new (opts: Record<string, unknown>) => AMapMarkerInstance;
  Polyline: new (opts: Record<string, unknown>) => AMapPolylineInstance;
  InfoWindow: new (opts: Record<string, unknown>) => AMapInfoWindowInstance;
  Pixel: new (x: number, y: number) => AMapPixelInstance;
  Scale: new () => unknown;
  ToolBar: new (opts?: Record<string, unknown>) => unknown;
}
