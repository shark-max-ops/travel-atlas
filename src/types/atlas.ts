export type MapScope = 'world' | 'china';

export type RegionStatus = 'unexplored' | 'wishlist' | 'transit' | 'visited' | 'home';

export type FrameStyle =
  | 'oak'
  | 'walnut'
  | 'polaroid'
  | 'film35'
  | 'postcard'
  | 'floating';

export type WashiStyle = 'sage-plaid' | 'cream-dot' | 'mist-stripe' | 'terracotta' | 'ochre-check';

export type GalleryViewMode = 'scrapbook' | 'corridor' | 'loupe';

export type TransportMode = 'flight' | 'train' | 'road' | 'ship';

export interface RegionProperties {
  id: string;            // "WORLD:JP" or "CN:532900"
  scope: MapScope;
  code?: string;         // ISO alpha-2 for world
  adcode?: string;       // GB/T 2260 6-digit code for China
  name: string;          // Official UTF-8 Chinese name
  shortName: string;     // Compact label ("大理", "日本")
  enName: string;        // English/romanized label ("DALI", "Japan")
  continent?: string;    // World continent in Chinese
  province?: string;     // China province short name
  provinceCode?: string;
  center: [number, number]; // [lon, lat]
  tiny?: boolean;
}

export interface TripVisit {
  id: string;
  title: string;
  startDate: string;     // "YYYY-MM-DD" or "YYYY-MM"
  endDate?: string;
  transportMode?: TransportMode;
  companions?: string;
  summary?: string;
}

export interface RegionRecord {
  regionId: string;
  scope: MapScope;
  status: RegionStatus;
  firstVisitedAt?: string;   // "YYYY-MM-DD"
  coverPhotoId?: string;
  tintColor?: string;        // Botanical watercolor hex
  signatureNote?: string;    // One-line caption on map hover
  diaryNote?: string;        // Longer scrapbook page reflection
  visits: TripVisit[];
  updatedAt: number;
}

export interface PhotoExif {
  camera?: string;
  lens?: string;
  focal?: string;
}

export interface MemoryPhoto {
  id: string;
  regionId: string;
  visitId?: string;
  mediaType?: 'image' | 'video';
  videoUrl?: string;
  durationSec?: number;
  thumbKey: string;
  fullKey: string;
  width: number;
  height: number;
  frameStyle: FrameStyle;
  washiStyle: WashiStyle;
  tiltDeg: number;           // Subtle scrapbook polaroid angle (-3.5..3.5)
  caption: string;
  storyBack: string;         // 180-degree flipped diary note
  takenAt?: string;          // "YYYY-MM-DD"
  locationNote?: string;
  weather?: string;
  companions?: string;
  gps?: { lat: number; lng: number };
  exif?: PhotoExif;
  palette: [string, string];
  order: number;
  createdAt: number;
}

export interface AtlasSettings {
  soundEnabled: boolean;
  motionMode: 'cinematic' | 'fast' | 'reduced';
  defaultFrameStyle: FrameStyle;
  showFlightArcs: boolean;
  showLabelsOnMap: boolean;
  lastBackupAt?: number;
  localFolderName?: string;
}

export interface ExifImportItem {
  id: string;
  file: File;
  previewUrl: string;
  takenAt?: string;
  gps?: { lat: number; lng: number };
  exif?: PhotoExif;
  matchedRegionId: string | null;
  matchedRegionLabel: string | null;
  selectedRegionId: string;
  selected: boolean;
}

export const WATERCOLOR_PALETTE = [
  '#C97B5D', // 陶土赤褐 Terracotta
  '#7D9B7E', // 鼠尾草绿 Sage
  '#D2A85E', // 暖麦穗赭 Ochre
  '#6D889D', // 雾霭青蓝 Mist Blue
  '#C69792', // 烟霞藕粉 Dusty Rose
  '#9A8A68', // 苔藓亚麻 Olive Linen
] as const;

export const STATUS_META: Record<
  RegionStatus,
  { label: string; shortLabel: string; description: string; color: string }
> = {
  unexplored: {
    label: '未踏足',
    shortLabel: '迷雾',
    description: '尚待探索的未知地域',
    color: '#D5CBB8',
  },
  wishlist: {
    label: '心愿清单',
    shortLabel: '想去',
    description: '标上一枚星标，留给下一段远行',
    color: '#B5925B',
  },
  transit: {
    label: '途径中转',
    shortLabel: '路过',
    description: '短暂停留或转机，不计入正式点亮率',
    color: '#8E99A2',
  },
  visited: {
    label: '已点亮',
    shortLabel: '去过',
    description: '水彩晕染点亮并开启穿越记忆展厅',
    color: '#C97B5D',
  },
  home: {
    label: '故乡 / 旅居',
    shortLabel: '居所',
    description: '曾经长居或归属之地，配双环黄铜印记',
    color: '#6D889D',
  },
};

export const FRAME_STYLES: Array<{
  id: FrameStyle;
  name: string;
  subtitle: string;
}> = [
  { id: 'oak', name: '白橡原木', subtitle: '浅白橡木框 · 无酸卡纸' },
  { id: 'walnut', name: '黑胡桃木', subtitle: '经典深胡桃 · 黄铜铭牌' },
  { id: 'polaroid', name: '宝丽来', subtitle: '宽底相纸 · 和纸胶带' },
  { id: 'film35', name: '35mm 胶片', subtitle: '复古齿孔 · 暗房感光边' },
  { id: 'postcard', name: '邮戳明信片', subtitle: '邮票齿边 · 经纬邮戳' },
  { id: 'floating', name: '悬浮画框', subtitle: '无界画幅 · 漫反射暖光' },
];

export const WASHI_STYLES: Array<{ id: WashiStyle; name: string }> = [
  { id: 'sage-plaid', name: '鼠尾草格纹' },
  { id: 'cream-dot', name: '奶咖波点' },
  { id: 'mist-stripe', name: '雾蓝细纹' },
  { id: 'terracotta', name: '暖陶纯纸' },
  { id: 'ochre-check', name: '麦穗格子' },
];

export function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function pickRegionWatercolor(regionId: string): string {
  return WATERCOLOR_PALETTE[hashString(regionId) % WATERCOLOR_PALETTE.length];
}

export function pickWashiStyle(seed: string): WashiStyle {
  return WASHI_STYLES[hashString(seed) % WASHI_STYLES.length].id;
}
