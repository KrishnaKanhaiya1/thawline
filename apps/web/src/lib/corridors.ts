export type CorridorId = 'manali-atal-tunnel' | 'kufri-narkanda' | 'tangmarg-gulmarg';

export interface CorridorMeta {
  id: CorridorId;
  shortLabel: string;
  region: string;
  highway: string;
  elevationRangeLabel: string;
  defaultSpeedKmh: number;
  /** Initial camera pose (valley approach looking toward high ridge) */
  valleyCamera: {
    center: [number, number];
    zoom: number;
    pitch: number;
    bearing: number;
  };
  highCamera: {
    center: [number, number];
    zoom: number;
    pitch: number;
    bearing: number;
  };
  /** Named geographic milestones by closest corridor km (for hairline pins) */
  landmarks: Array<{ km: number; label: string }>;
}

export const CORRIDOR_LIST: CorridorMeta[] = [
  {
    id: 'manali-atal-tunnel',
    shortLabel: 'Manali – Atal Tunnel',
    region: 'Himachal Pradesh · Pir Panjal',
    highway: 'NH-3',
    elevationRangeLabel: '1,894–3,069 m',
    defaultSpeedKmh: 35,
    valleyCamera: {
      center: [77.157, 32.302],
      zoom: 11.45,
      pitch: 52,
      bearing: -26,
    },
    highCamera: {
      center: [77.168, 32.288],
      zoom: 11.2,
      pitch: 46,
      bearing: -38,
    },
    landmarks: [
      { km: 0, label: 'Manali' },
      { km: 4.6, label: 'Palchan' },
      { km: 8.7, label: 'Dhundi Bend' },
    ],
  },
  {
    id: 'kufri-narkanda',
    shortLabel: 'Kufri – Narkanda',
    region: 'Himachal Pradesh · Shimla Ridge',
    highway: 'NH-5',
    elevationRangeLabel: '2,200–2,708 m',
    defaultSpeedKmh: 30,
    valleyCamera: {
      center: [77.365, 31.170],
      zoom: 11.2,
      pitch: 48,
      bearing: 16,
    },
    highCamera: {
      center: [77.355, 31.158],
      zoom: 11.2,
      pitch: 46,
      bearing: 12,
    },
    landmarks: [
      { km: 0, label: 'Kufri' },
      { km: 8.9, label: 'Theog' },
      { km: 27.1, label: 'Narkanda' },
    ],
  },
  {
    id: 'tangmarg-gulmarg',
    shortLabel: 'Tangmarg – Gulmarg',
    region: 'Jammu & Kashmir · Baramulla',
    highway: 'Gulmarg Rd',
    elevationRangeLabel: '2,150–2,650 m',
    defaultSpeedKmh: 25,
    valleyCamera: {
      center: [74.404, 34.052],
      zoom: 12.5,
      pitch: 52,
      bearing: -92,
    },
    highCamera: {
      center: [74.412, 34.049],
      zoom: 11.5,
      pitch: 46,
      bearing: -108,
    },
    landmarks: [
      { km: 0, label: 'Tangmarg' },
      { km: 2.3, label: 'Drung Bend' },
    ],
  },
];

export const CORRIDOR_META_MAP: Record<CorridorId, CorridorMeta> = {
  'manali-atal-tunnel': CORRIDOR_LIST[0]!,
  'kufri-narkanda': CORRIDOR_LIST[1]!,
  'tangmarg-gulmarg': CORRIDOR_LIST[2]!,
};
