import type { TimeOfDay } from '../config/gameConfig';

export interface Palette {
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  /** Sky colour at the top of the screen when high up. */
  skyHigh: string;
  sun: string;
  sunGlow: string;
  /** Sun position as a fraction of the screen. */
  sunX: number;
  sunY: number;
  haze: string;
  mountainFar: string;
  mountainMid: string;
  hillNear: string;
  fieldColors: string[];
  grassFar: string;
  grassNear: string;
  tree: string;
  treeDark: string;
  asphalt: string;
  asphaltLight: string;
  shoulder: string;
  marking: string;
  cloudLight: string;
  cloudShade: string;
  building: string;
  buildingShade: string;
  glass: string;
  /** How strongly artificial lights show, 0..1. */
  lights: number;
  /** Shadow strength, 0..1. */
  shadow: number;
}

export const PALETTES: Record<TimeOfDay, Palette> = {
  day: {
    skyTop: '#21588b',
    skyMid: '#61a5d4',
    skyHorizon: '#cfe6f7',
    skyHigh: '#1d4fae',
    sun: '#fffbe8',
    sunGlow: 'rgba(255,250,220,0.35)',
    sunX: 0.78,
    sunY: 0.31,
    haze: '#c7dcea',
    mountainFar: '#9db8cf',
    mountainMid: '#7f9fb4',
    hillNear: '#517584',
    fieldColors: ['#7fa95b', '#8fb562', '#a5b866', '#6e9a50', '#b9b36e', '#93a85a'],
    grassFar: '#7e9765',
    grassNear: '#496138',
    tree: '#3f6b34',
    treeDark: '#2c4f26',
    asphalt: '#3b3f45',
    asphaltLight: '#4a4f56',
    shoulder: '#6b6f68',
    marking: '#f2f2ee',
    cloudLight: '#ffffff',
    cloudShade: '#849fbc',
    building: '#d9dde2',
    buildingShade: '#a9b0ba',
    glass: '#4e6b88',
    lights: 0.15,
    shadow: 0.32,
  },
  golden: {
    skyTop: '#304b77',
    skyMid: '#d58b79',
    skyHorizon: '#ffc678',
    skyHigh: '#26427e',
    sun: '#fff1c4',
    sunGlow: 'rgba(255,190,110,0.45)',
    sunX: 0.834,
    sunY: 0.794,
    haze: '#e9c39a',
    mountainFar: '#ac8190',
    mountainMid: '#715e79',
    hillNear: '#464457',
    fieldColors: ['#8f9a4f', '#a8a052', '#b89e58', '#7d8e47', '#c3a35f', '#98944c'],
    grassFar: '#84785a',
    grassNear: '#4a5037',
    tree: '#4c5a2e',
    treeDark: '#343f20',
    asphalt: '#45403f',
    asphaltLight: '#56504d',
    shoulder: '#7a7263',
    marking: '#fff1dc',
    cloudLight: '#fff0c9',
    cloudShade: '#955f72',
    building: '#e8d5c0',
    buildingShade: '#a88f86',
    glass: '#6b5a6e',
    lights: 0.45,
    shadow: 0.38,
  },
  dusk: {
    skyTop: '#141a3d',
    skyMid: '#4a3a6e',
    skyHorizon: '#ff8c5a',
    skyHigh: '#0b0f29',
    sun: '#ffc48a',
    sunGlow: 'rgba(255,120,80,0.5)',
    sunX: 0.88,
    sunY: 0.91,
    haze: '#8a5f78',
    mountainFar: '#4e3f63',
    mountainMid: '#3b3152',
    hillNear: '#2c2f38',
    fieldColors: ['#3a4436', '#414a38', '#4a4a3a', '#353f33', '#4f4b3d', '#3e4636'],
    grassFar: '#303144',
    grassNear: '#1d2030',
    tree: '#20281d',
    treeDark: '#161c14',
    asphalt: '#26272c',
    asphaltLight: '#303137',
    shoulder: '#3b3b3a',
    marking: '#c9c6c2',
    cloudLight: '#c99aa8',
    cloudShade: '#5d4870',
    building: '#7a7488',
    buildingShade: '#4e4a5c',
    glass: '#ffd28a',
    lights: 1,
    shadow: 0.12,
  },
};
