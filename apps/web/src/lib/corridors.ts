export type CorridorId = 'manali-atal-tunnel' | 'kufri-narkanda' | 'tangmarg-gulmarg';

export interface CorridorMeta {
  id: CorridorId;
  tabLabel: string;
  routeLabel: string;
  highwayLabel: string;
  regionLabel: string;
  defaultSpeedKmh: number;
  /** Diagonal viewing angle matching the valley axis so routes read clearly */
  bearing: number;
  pitch: number;
  /** Fallback bounds in case data hasn't loaded yet */
  fallbackBounds: [[number, number], [number, number]];
  /** Verified named highway towns (elevations ALWAYS derived from real DEM point) */
  landmarks: Array<{ km: number; label: string }>;
}

export const CORRIDOR_LIST: CorridorMeta[] = [
  {
    id: 'manali-atal-tunnel',
    tabLabel: 'Manali',
    routeLabel: 'Manali → Atal Tunnel',
    highwayLabel: 'NH-3',
    regionLabel: 'Himachal Pradesh',
    defaultSpeedKmh: 35,
    bearing: -32,
    pitch: 48,
    fallbackBounds: [
      [77.133, 32.2432],
      [77.1887, 32.3642],
    ],
    landmarks: [
      { km: 0, label: 'Manali' },
      { km: 4.6, label: 'Palchan' },
      { km: 8.7, label: 'Dhundi' },
    ],
  },
  {
    id: 'kufri-narkanda',
    tabLabel: 'Kufri',
    routeLabel: 'Kufri → Narkanda',
    highwayLabel: 'NH-5',
    regionLabel: 'Himachal Pradesh',
    defaultSpeedKmh: 30,
    bearing: 22,
    pitch: 48,
    fallbackBounds: [
      [77.2678, 31.0979],
      [77.4601, 31.2578],
    ],
    landmarks: [
      { km: 0, label: 'Kufri' },
      { km: 8.9, label: 'Theog' },
      { km: 27.1, label: 'Narkanda' },
    ],
  },
  {
    id: 'tangmarg-gulmarg',
    tabLabel: 'Gulmarg',
    routeLabel: 'Tangmarg → Gulmarg',
    highwayLabel: 'Gulmarg Rd',
    regionLabel: 'Jammu & Kashmir',
    defaultSpeedKmh: 25,
    bearing: -58,
    pitch: 46,
    fallbackBounds: [
      [74.3805, 34.0484],
      [74.4265, 34.0583],
    ],
    landmarks: [
      { km: 0, label: 'Tangmarg' },
      { km: 4.43, label: 'Gulmarg' },
    ],
  },
];

export const CORRIDOR_META_MAP: Record<CorridorId, CorridorMeta> = {
  'manali-atal-tunnel': CORRIDOR_LIST[0]!,
  'kufri-narkanda': CORRIDOR_LIST[1]!,
  'tangmarg-gulmarg': CORRIDOR_LIST[2]!,
};
