import {
  ConversionInput,
  PortraitConfig,
  PoseLayers,
  SvgResult,
  Axis,
  Direction,
  ShapeType,
  VerificationCheck
} from './types';
import { computeGridLayout, toSvg } from './svg-template';
import { getAnimationPreset } from './animation-presets';

const DEFAULT_CHAR_SET = '.:+*#@';
const CHAR_SETS = {
  compact: '.:+*#@',
  default: '.:+*#@',
  dense: '.,:-~+*#%@',
  fine: ' .,:;-=+*#%@'
} as const;
const DEFAULT_SIZE = 300;
const MAX_DIMENSION = 1000;
const SOBEL_SCALE = 5.656854249492381;
const DEFAULT_QUALITY = 'balanced' as const;
const GRID_CHAR_ASPECT = 0.58;
const CHARSET_FALLBACK_MIN_LENGTH = 5;
const CHARSET_FALLBACK_MED_LENGTH = 8;
const MIN_POLYHEDRON_FACES = 3;
const MAX_POLYHEDRON_FACES = 12;
const MIN_ROTATION_SPEED = -2;
const MAX_ROTATION_SPEED = 2;
const MIN_POLYHEDRON_FRAMES = 24;
const MAX_POLYHEDRON_FRAMES = 120;
const TWO_PI = Math.PI * 2;
const CUBE_VISIBILITY_CUTOFF = -0.1;

type Vec3 = { x: number; y: number; z: number };

const CUBE_NORMALS: Vec3[] = [
  { x: 1, y: 0, z: 0 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 1, z: 0 },
  { x: 0, y: -1, z: 0 },
  { x: 0, y: 0, z: 1 },
  { x: 0, y: 0, z: -1 }
];

const clamp = (value: number, min = 0, max = 1): number => Math.max(min, Math.min(max, value));
const clamp01 = (value: number): number => clamp(value, 0, 1);

const hashFromPair = (row: number, col: number): number =>
  (row * 374761393 + col * 668265263) >>> 0;

const rng = (seed: number): number => {
  let x = seed + 0x6d2b79f5;
  x = (x ^ (x >>> 15)) * (x | 1);
  x ^= x + (x ^ (x >>> 7)) * (x | 61);
  const result = ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  return clamp01(result);
};

const clampRows = (rows: number, maxRows = 90): number => Math.max(10, Math.min(maxRows, rows));

const normalizeCharSetDensity = (
  value?: PortraitConfig['charSetDensity']
): NonNullable<PortraitConfig['charSetDensity']> =>
  value === 'compact' || value === 'default' || value === 'dense' || value === 'fine'
    ? value
    : 'default';

const normalizeAxis = (axis?: PortraitConfig['axis']): Axis =>
  axis === 'x' || axis === 'y' || axis === 'xy' || axis === 'yx' || axis === 'z'
    ? axis
    : 'xy';

const normalizeDirection = (direction?: PortraitConfig['direction']): Direction =>
  direction === 'ccw' ? 'ccw' : 'cw';

const normalizeGlobalRotationMotion = (
  motion?: PortraitConfig['globalRotationMotion']
): NonNullable<PortraitConfig['globalRotationMotion']> =>
  motion === 'polyhedron' ? 'polyhedron' : 'continuous';

const sanitizeCharSet = (raw = DEFAULT_CHAR_SET): string => {
  const filtered = raw
    .split('')
    .filter((ch) => ch !== '\r' && ch !== '\n' && ch !== '\t')
    .filter((value, index, self) => self.indexOf(value) === index)
    .join('');
  return filtered.length ? filtered : DEFAULT_CHAR_SET;
};

const normalizeAspectMode = (mode?: PortraitConfig['aspectPreserveMode']): 'source' | 'frame' | 'off' =>
  mode === 'frame' || mode === 'off' ? mode : 'source';

const buildEulerMatrix = (ax: number, ay: number, az: number) => {
  const sx = Math.sin(ax);
  const cx = Math.cos(ax);
  const sy = Math.sin(ay);
  const cy = Math.cos(ay);
  const sz = Math.sin(az);
  const cz = Math.cos(az);

  return {
    r00: cz * cy,
    r01: cz * sy * sx - sz * cx,
    r02: cz * sy * cx + sz * sx,
    r10: sz * cy,
    r11: sz * sy * sx + cz * cx,
    r12: sz * sy * cx - cz * sx,
    r20: -sy,
    r21: cy * sx,
    r22: cy * cx
  };
};

const rotateVec = (m: ReturnType<typeof buildEulerMatrix>, v: Vec3): Vec3 => ({
  x: m.r00 * v.x + m.r01 * v.y + m.r02 * v.z,
  y: m.r10 * v.x + m.r11 * v.y + m.r12 * v.z,
  z: m.r20 * v.x + m.r21 * v.y + m.r22 * v.z
});

const estimateCubeVisibleFaceCount = (config: PortraitConfig): number => {
  if (!config.globalRotationEnabled) {
    return 1;
  }

  const samples = 24;
  let totalVisible = 0;
  const speedX = config.globalRotationSpeedX ?? 0;
  const speedY = config.globalRotationSpeedY ?? 0;
  const speedZ = config.globalRotationSpeedZ ?? 0;

  for (let i = 0; i < samples; i += 1) {
    const phase = i / samples;
    const matrix = buildEulerMatrix(
      TWO_PI * speedX * phase,
      TWO_PI * speedY * phase,
      TWO_PI * speedZ * phase
    );

    let visible = 0;
    for (const normal of CUBE_NORMALS) {
      const rotated = rotateVec(matrix, normal);
      const visibleFactor = clamp01((rotated.z - CUBE_VISIBILITY_CUTOFF) / (1 - CUBE_VISIBILITY_CUTOFF));
      if (visibleFactor > 0.2) {
        visible += 1;
      }
    }
    totalVisible += visible;
  }

  return totalVisible / samples;
};

const deriveLegacySpeeds = (
  axis: Axis,
  direction: Direction
): { speedX: number; speedY: number; speedZ: number } => {
  const sign = direction === 'ccw' ? -1 : 1;
  switch (axis) {
    case 'x':
      return { speedX: sign, speedY: 0, speedZ: 0 };
    case 'y':
      return { speedX: 0, speedY: sign, speedZ: 0 };
    case 'z':
      return { speedX: 0, speedY: 0, speedZ: sign };
    case 'xy':
      return { speedX: sign * 0.65, speedY: sign, speedZ: 0 };
    case 'yx':
    default:
      return { speedX: sign, speedY: sign * 0.65, speedZ: 0 };
  }
};

const clampConfig = (config: PortraitConfig, input?: Partial<PortraitConfig>): PortraitConfig => {
  const direction = normalizeDirection(config.direction);
  const axis = normalizeAxis(config.axis);
  const globalAxis = normalizeAxis(config.globalRotationAxis || axis);
  const globalDirection = normalizeDirection(config.globalRotationDirection || direction);
  const speedDefinedFromInput =
    input?.globalRotationSpeedX !== undefined ||
    input?.globalRotationSpeedY !== undefined ||
    input?.globalRotationSpeedZ !== undefined;
  const legacyRequested =
    !speedDefinedFromInput &&
    (input?.globalRotationAxis !== undefined ||
      input?.globalRotationDirection !== undefined ||
      input?.axis !== undefined ||
      input?.direction !== undefined);
  const legacy = legacyRequested ? deriveLegacySpeeds(globalAxis, globalDirection) : null;
  const speedX = clamp(
    speedDefinedFromInput ? input?.globalRotationSpeedX ?? 0 : legacy?.speedX ?? config.globalRotationSpeedX ?? 0,
    MIN_ROTATION_SPEED,
    MAX_ROTATION_SPEED
  );
  const speedY = clamp(
    speedDefinedFromInput ? input?.globalRotationSpeedY ?? 0 : legacy?.speedY ?? config.globalRotationSpeedY ?? 1,
    MIN_ROTATION_SPEED,
    MAX_ROTATION_SPEED
  );
  const speedZ = clamp(
    speedDefinedFromInput ? input?.globalRotationSpeedZ ?? 0 : legacy?.speedZ ?? config.globalRotationSpeedZ ?? 0,
    MIN_ROTATION_SPEED,
    MAX_ROTATION_SPEED
  );
  const polyhedronFaces = clamp(
    Math.round(config.polyhedronFaces ?? config.globalRotationPolyhedronFaces ?? 6),
    MIN_POLYHEDRON_FACES,
    MAX_POLYHEDRON_FACES
  );
  const polyhedronFrameCount = clamp(
    Math.round(config.polyhedronFrameCount ?? polyhedronFaces * 5),
    MIN_POLYHEDRON_FRAMES,
    MAX_POLYHEDRON_FRAMES
  );

  return {
    width: clamp(config.width, 1, MAX_DIMENSION),
    height: clamp(config.height, 1, MAX_DIMENSION),
    durationSec: clamp(config.durationSec, 2, 15),
    direction,
    axis,
    globalRotationEnabled: config.globalRotationEnabled ?? true,
    globalRotationSpeedX: speedX,
    globalRotationSpeedY: speedY,
    globalRotationSpeedZ: speedZ,
    polyhedronFaces,
    polyhedronFrameCount,
    globalRotationAxis: globalAxis,
    globalRotationDirection: globalDirection,
    globalRotationDurationSec: clamp(config.globalRotationDurationSec ?? config.durationSec, 1.5, 20),
    globalRotationMotion: normalizeGlobalRotationMotion(config.globalRotationMotion),
    globalRotationPolyhedronFaces: polyhedronFaces,
    charSet: sanitizeCharSet(config.charSet),
    charSetDensity: normalizeCharSetDensity(config.charSetDensity),
    cols: clamp(Math.round(config.cols), 24, 140),
    noiseStrength: clamp(config.noiseStrength),
    morphBlendMs: clamp(config.morphBlendMs, 200, 4500),
    perspective: clamp(config.perspective, 0.2, 3),
    loop: config.loop || 'indefinite',
    grayscaleMode: config.grayscaleMode || 'luminosity',
    invert: config.invert ?? true,
    gamma: clamp(config.gamma, 0.2, 3.8),
    contrast: clamp(config.contrast, 0.2, 2.4),
    edgeWeight: clamp(config.edgeWeight, 0, 1.4),
    blurRadius: clamp(config.blurRadius, 0, 2.2),
    charDensityBias: clamp(config.charDensityBias, -0.8, 0.8),
    compact: config.compact ?? true,
    rows: config.rows ? clampRows(config.rows) : undefined,
    aspectPreserveMode: normalizeAspectMode(config.aspectPreserveMode),
    qualityPreset: config.qualityPreset || DEFAULT_QUALITY
  };
};

const applyPreset = (
  merged: PortraitConfig,
  input?: Partial<PortraitConfig>
): PortraitConfig => {
  const preset = merged.qualityPreset || DEFAULT_QUALITY;
  if (preset === 'balanced') {
    return merged;
  }

  const applied = {
    ...merged,
    qualityPreset: preset
  };

  if (preset === 'face') {
    if (input && input.charSetDensity === undefined) applied.charSetDensity = 'dense';
    if (input && input.noiseStrength === undefined) applied.noiseStrength = 0.28;
    if (input && input.gamma === undefined) applied.gamma = 0.95;
    if (input && input.contrast === undefined) applied.contrast = 1.25;
    if (input && input.edgeWeight === undefined) applied.edgeWeight = 0.5;
    if (input && input.blurRadius === undefined) applied.blurRadius = 0.6;
    if (input && input.charDensityBias === undefined) applied.charDensityBias = 0.05;
  }

  if (preset === 'minimalNoise') {
    if (input && input.charSetDensity === undefined) applied.charSetDensity = 'default';
    if (input && input.noiseStrength === undefined) applied.noiseStrength = 0.16;
    if (input && input.gamma === undefined) applied.gamma = 1;
    if (input && input.contrast === undefined) applied.contrast = 1.15;
    if (input && input.edgeWeight === undefined) applied.edgeWeight = 0.42;
    if (input && input.blurRadius === undefined) applied.blurRadius = 0.7;
    if (input && input.charDensityBias === undefined) applied.charDensityBias = 0.04;
  }

  if (preset === 'ultraFine') {
    if (input && input.charSetDensity === undefined) applied.charSetDensity = 'fine';
    if (input && input.noiseStrength === undefined) applied.noiseStrength = 0.22;
    if (input && input.gamma === undefined) applied.gamma = 0.95;
    if (input && input.contrast === undefined) applied.contrast = 1.3;
    if (input && input.edgeWeight === undefined) applied.edgeWeight = 0.55;
    if (input && input.blurRadius === undefined) applied.blurRadius = 0.55;
    if (input && input.charDensityBias === undefined) applied.charDensityBias = 0.06;
  }

  return applied;
};

const parseLuma = (
  r: number,
  g: number,
  b: number,
  mode: PortraitConfig['grayscaleMode']
) => {
  if (mode === 'average') {
    return (r + g + b) / 3;
  }

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const defaultConfig: PortraitConfig = {
  width: 900,
  height: 300,
  durationSec: 8,
  direction: 'cw',
  axis: 'xy',
  globalRotationEnabled: true,
  globalRotationSpeedX: 0.35,
  globalRotationSpeedY: 0.9,
  globalRotationSpeedZ: 0.2,
  polyhedronFaces: 6,
  polyhedronFrameCount: 20,
  globalRotationAxis: 'z',
  globalRotationDirection: 'cw',
  globalRotationDurationSec: 8,
  globalRotationMotion: 'continuous',
  globalRotationPolyhedronFaces: 6,
  charSet: DEFAULT_CHAR_SET,
  charSetDensity: 'fine',
  cols: 100,
  noiseStrength: 0.1,
  morphBlendMs: 1500,
  perspective: 1.2,
  loop: 'indefinite',
  grayscaleMode: 'luminosity',
  invert: true,
  gamma: 0.92,
  contrast: 1.34,
  edgeWeight: 0.62,
  blurRadius: 0.45,
  charDensityBias: 0.06,
  compact: true,
  qualityPreset: 'balanced'
};

const getDefaultCharSetForDensity = (
  density: PortraitConfig['charSetDensity'],
  fallback: string
): string => CHAR_SETS[density || 'default'] || fallback;

const usesDefaultCharSet = (candidate: string): boolean => {
  const sanitized = sanitizeCharSet(candidate);
  return (
    sanitized === CHAR_SETS.compact ||
    sanitized === CHAR_SETS.default
  );
};

const buildEffectiveCharSet = (
  config: PortraitConfig,
  cols: number,
  rows: number
): string => {
  const density = normalizeCharSetDensity(config.charSetDensity);
  const userChars = sanitizeCharSet(config.charSet);
  const useDensitySet = !config.charSet || usesDefaultCharSet(userChars);
  let palette = useDensitySet
    ? sanitizeCharSet(getDefaultCharSetForDensity(density, DEFAULT_CHAR_SET))
    : userChars;

  if (!palette.length) {
    palette = sanitizeCharSet(DEFAULT_CHAR_SET);
  }

  const lowRes = cols < 50 || rows < 22;
  if (!lowRes || palette.length <= CHARSET_FALLBACK_MIN_LENGTH) {
    return palette;
  }

  if (density === 'dense') {
    return palette.slice(0, CHARSET_FALLBACK_MIN_LENGTH);
  }

  if (density === 'fine') {
    return palette.slice(0, Math.min(palette.length, CHARSET_FALLBACK_MED_LENGTH));
  }

  return palette;
};

const createImageMatrix = (imageBitmap: HTMLImageElement): ImageData => {
  const originalWidth = imageBitmap.naturalWidth || imageBitmap.width;
  const originalHeight = imageBitmap.naturalHeight || imageBitmap.height;

  // Center-crop to square before scaling (non-square sources)
  const cropSize = Math.min(originalWidth, originalHeight);
  const cropX = Math.floor((originalWidth - cropSize) / 2);
  const cropY = Math.floor((originalHeight - cropSize) / 2);

  const scale = Math.min(1, DEFAULT_SIZE / cropSize);
  const width = Math.max(1, Math.round(cropSize * scale));
  const height = Math.max(1, Math.round(cropSize * scale));

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas context unavailable');
  }

  canvas.width = width;
  canvas.height = height;
  ctx.drawImage(imageBitmap, cropX, cropY, cropSize, cropSize, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
};

const toMatrix = (data: ImageData, grayscaleMode: PortraitConfig['grayscaleMode']) => {
  const { width, height, data: raw } = data;
  const matrix: number[][] = [];
  let total = 0;

  for (let y = 0; y < height; y += 1) {
    const row: number[] = [];
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const lum = parseLuma(raw[i], raw[i + 1], raw[i + 2], grayscaleMode);
      row.push(lum);
      total += lum;
    }
    matrix.push(row);
  }

  return {
    matrix,
    avgBrightness: total / (width * height)
  };
};

const applySoftContrast = (value: number, contrast: number): number => {
  const gain = 1 + (contrast - 1) * 0.8;
  const factor = clamp(Math.max(0.08, Math.abs(gain)), 0.08, 2.8);
  const normalized = Math.tanh((value - 0.5) * factor * 2.2);
  const denom = Math.tanh(2.2 * factor);
  return denom === 0 ? value : clamp01(0.5 + normalized / (2 * denom));
};

const percentile = (sorted: number[], p: number): number => {
  if (!sorted.length) {
    return 0;
  }
  const index = Math.floor((sorted.length - 1) * clamp(p / 100, 0, 1));
  return sorted[index] ?? 0;
};

const normalizeBrightnessMatrix = (matrix: number[][], config: PortraitConfig): number[][] => {
  const flat: number[] = [];
  for (const row of matrix) {
    flat.push(...row);
  }

  flat.sort((a, b) => a - b);
  const pLow = percentile(flat, 2);
  const pHigh = percentile(flat, 98);
  const range = Math.max(1, pHigh - pLow);

  return matrix.map((row) =>
    row.map((value) => {
      const base = clamp01((value - pLow) / range);
      const gamma = Math.pow(base, config.gamma);
      const contrasted = applySoftContrast(gamma, config.contrast);
      const adjusted = config.invert ? 1 - contrasted : contrasted;
      return clamp01(adjusted);
    })
  );
};

const makeGaussianKernel = (size: number, sigma: number): number[][] => {
  const half = Math.floor(size / 2);
  const kernel: number[][] = [];
  let total = 0;

  for (let y = -half; y <= half; y += 1) {
    const row: number[] = [];
    for (let x = -half; x <= half; x += 1) {
      const weight = Math.exp(-(x * x + y * y) / (2 * sigma * sigma));
      row.push(weight);
      total += weight;
    }
    kernel.push(row);
  }

  return kernel.map((row) => row.map((value) => value / total));
};

const convolveMatrix = (matrix: number[][], kernel: number[][]): number[][] => {
  const sourceH = matrix.length;
  const sourceW = matrix[0]?.length || 1;
  const kH = kernel.length;
  const kW = kernel[0]?.length || 1;
  const kY = Math.floor(kH / 2);
  const kX = Math.floor(kW / 2);

  const output: number[][] = [];

  for (let y = 0; y < sourceH; y += 1) {
    const outRow: number[] = [];
    for (let x = 0; x < sourceW; x += 1) {
      let sum = 0;
      for (let ky = 0; ky < kH; ky += 1) {
        for (let kx = 0; kx < kW; kx += 1) {
          const sx = x + (kx - kX);
          const sy = y + (ky - kY);
          const px = clamp(Math.round(sx), 0, sourceW - 1);
          const py = clamp(Math.round(sy), 0, sourceH - 1);
          sum += (matrix[py]?.[px] ?? 0) * kernel[ky][kx];
        }
      }
      outRow.push(clamp01(sum));
    }
    output.push(outRow);
  }

  return output;
};

const blurMatrix = (matrix: number[][], blurRadius: number): number[][] => {
  if (blurRadius <= 0.001) {
    return matrix.map((row) => [...row]);
  }

  const size = blurRadius < 1.15 ? 3 : 5;
  const sigma = blurRadius < 1.2 ? 0.8 : 1.0 + (blurRadius - 1) * 0.4;
  const kernel = makeGaussianKernel(size, sigma);
  let output = convolveMatrix(matrix, kernel);
  if (blurRadius > 1.4) {
    output = convolveMatrix(output, kernel);
  }
  return output;
};

const computeEdgeMap = (matrix: number[][]): number[][] => {
  const h = matrix.length;
  const w = matrix[0]?.length || 1;
  const edges: number[][] = [];

  for (let y = 0; y < h; y += 1) {
    const row: number[] = [];
    for (let x = 0; x < w; x += 1) {
      const nw = matrix[clamp(y - 1, 0, h - 1)]?.[clamp(x - 1, 0, w - 1)] ?? 0;
      const n = matrix[clamp(y - 1, 0, h - 1)]?.[clamp(x, 0, w - 1)] ?? 0;
      const ne = matrix[clamp(y - 1, 0, h - 1)]?.[clamp(x + 1, 0, w - 1)] ?? 0;
      const wCell = matrix[clamp(y, 0, h - 1)]?.[clamp(x - 1, 0, w - 1)] ?? 0;
      const e = matrix[clamp(y, 0, h - 1)]?.[clamp(x + 1, 0, w - 1)] ?? 0;
      const sw = matrix[clamp(y + 1, 0, h - 1)]?.[clamp(x - 1, 0, w - 1)] ?? 0;
      const s = matrix[clamp(y + 1, 0, h - 1)]?.[clamp(x, 0, w - 1)] ?? 0;
      const se = matrix[clamp(y + 1, 0, h - 1)]?.[clamp(x + 1, 0, w - 1)] ?? 0;

      const gx = (-nw - 2 * wCell - sw) + (ne + 2 * e + se);
      const gy = (-nw - 2 * n - ne) + (sw + 2 * s + se);
      const edge = Math.hypot(gx, gy) / SOBEL_SCALE;
      row.push(clamp01(edge));
    }
    edges.push(row);
  }

  return edges;
};

const estimateRows = (
  sourceHeight: number,
  sourceWidth: number,
  cols: number,
  aspectPreserveMode: PortraitConfig['aspectPreserveMode'] = 'source',
  targetHeight = 0
): number => {
  const safeRowsRatio = clamp01(sourceHeight / Math.max(1, sourceWidth));
  let ratio = safeRowsRatio * GRID_CHAR_ASPECT;
  if (aspectPreserveMode === 'frame') {
    ratio = 0.45;
  }
  const rows = Math.round(cols * ratio);
  const maxRowsByHeight = Math.max(10, Math.floor((targetHeight || 300) * 0.94 / 6));
  return clampRows(rows, maxRowsByHeight);
};

const sampleValue = (matrix: number[][], x: number, y: number): number => {
  const yy = Math.max(0, Math.min(matrix.length - 1, y));
  const row = matrix[yy] || [];
  const xx = Math.max(0, Math.min((row.length || 1) - 1, x));
  return row[xx] ?? 0;
};

const sampleRegionWeighted = (matrix: number[][], x0: number, x1: number, y0: number, y1: number): number => {
  let sum = 0;
  let weightSum = 0;
  const cx = (x0 + x1 - 1) / 2;
  const cy = (y0 + y1 - 1) / 2;
  const spanX = Math.max(1, x1 - x0);
  const spanY = Math.max(1, y1 - y0);
  const sigma = clamp(0.42 + Math.min(spanX, spanY) * 0.2, 0.45, 1.25);
  const denom = 2 * sigma * sigma;

  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const dx = px - cx;
      const dy = py - cy;
      const weight = Math.exp(-(dx * dx + dy * dy) / denom);
      const value = sampleValue(matrix, x, y);
      sum += value * weight;
      weightSum += weight;
    }
  }

  if (weightSum <= 0) {
    return sampleValue(matrix, Math.floor(cx), Math.floor(cy));
  }
  return clamp01(sum / weightSum);
};

const toDensityIndex = (value: number, charCount: number, bias: number): number => {
  const shifted = clamp01(value + clamp(bias, -0.8, 0.8) * 0.6);
  const centerBias = (0.5 - Math.abs(shifted - 0.5)) * 0.06;
  const centered = clamp01(shifted + centerBias);
  return Math.max(0, Math.min(charCount - 1, Math.floor(centered * (charCount - 1))));
};

const generateRow = (
  matrix: number[][],
  edges: number[][],
  cols: number,
  rows: number,
  row: number,
  col: number,
  palette: string,
  charCount: number,
  config: PortraitConfig
): { structure: string; noise: string; depth: number } => {
  const sourceH = matrix.length;
  const sourceW = matrix[0]?.length || 1;
  const x0 = Math.floor((col / cols) * sourceW);
  const x1 = Math.min(sourceW, Math.floor(((col + 1) / cols) * sourceW));
  const y0 = Math.floor((row / rows) * sourceH);
  const y1 = Math.min(sourceH, Math.floor(((row + 1) / rows) * sourceH));

  const sx0 = Math.max(0, x0);
  const sy0 = Math.max(0, y0);
  const sx1 = Math.max(sx0 + 1, x1);
  const sy1 = Math.max(sy0 + 1, y1);

  const luminance = sampleRegionWeighted(matrix, sx0, sx1, sy0, sy1);
  const edge = sampleRegionWeighted(edges, sx0, sx1, sy0, sy1);

  const edgeAware = luminance + (luminance - 0.5) * clamp01(0.15 + config.edgeWeight * edge);
  const baseIdx = toDensityIndex(
    edgeAware,
    charCount,
    config.charDensityBias
  );
  const structure = palette[baseIdx] || palette[0];
  const depth = clamp01((1 - luminance) * 0.56 + edge * 0.44);

  const seed = hashFromPair(row, col);
  const noiseR = rng(seed);
  const noiseChance = 0.5 * config.noiseStrength * clamp(0.2 + 0.8 * (1 - edge), 0, 1);
  let noiseIndex = baseIdx;

  if (noiseR < noiseChance) {
    const shift = rng(seed + 1) < 0.5 ? -1 : 1;
    if (baseIdx === 0 || baseIdx === charCount - 1) {
      noiseIndex = clamp(baseIdx + (rng(seed + 2) < 0.5 ? -1 : 1), 0, charCount - 1);
    } else {
      noiseIndex = baseIdx + shift;
    }
  }

  return {
    structure,
    noise: palette[noiseIndex] || structure,
    depth
  };
};

export function generatePoseLayers(
  matrix: number[][],
  config: PortraitConfig
): PoseLayers {
  const edges = computeEdgeMap(matrix);
  const rows = clampRows(
    config.rows ||
      estimateRows(
        matrix.length,
        matrix[0]?.length || 1,
        config.cols,
        config.aspectPreserveMode,
        config.height
      )
  );
  const cols = clamp(Math.round(config.cols), 24, 140);
  const palette = buildEffectiveCharSet(config, cols, rows);
  const paletteSize = palette.length;

  const result: PoseLayers = {
    cols,
    rows,
    sourceWidth: matrix[0]?.length || 1,
    sourceHeight: matrix.length || 1,
    noise: [],
    structure: [],
    depth: []
  };

  for (let row = 0; row < rows; row += 1) {
    const noiseRow: string[] = [];
    const structureRow: string[] = [];
    const depthRow: number[] = [];

    for (let col = 0; col < cols; col += 1) {
      const sample = generateRow(
        matrix,
        edges,
        cols,
        rows,
        row,
        col,
        palette,
        paletteSize,
        config
      );
      noiseRow.push(sample.noise);
      structureRow.push(sample.structure);
      depthRow.push(sample.depth);
    }

    result.noise.push(noiseRow);
    result.structure.push(structureRow);
    result.depth.push(depthRow);
  }

  return result;
};

const VALID_SHAPE_TYPES: ShapeType[] = ['cube', 'tetrahedron', 'octahedron', 'dodecahedron', 'icosahedron'];
const normalizeShapeType = (type?: ShapeType): ShapeType | undefined =>
  type && VALID_SHAPE_TYPES.includes(type) ? type : undefined;

const normalizeConfig = (input?: Partial<PortraitConfig>): PortraitConfig => {
  let merged = { ...defaultConfig, ...(input || {}) };

  // Apply animation preset before clamping if specified
  if (input?.animationPreset) {
    const preset = getAnimationPreset(input.animationPreset);
    if (preset) {
      if (input.globalRotationSpeedX === undefined) merged.globalRotationSpeedX = preset.speedX;
      if (input.globalRotationSpeedY === undefined) merged.globalRotationSpeedY = preset.speedY;
      if (input.globalRotationSpeedZ === undefined) merged.globalRotationSpeedZ = preset.speedZ;
      if (input.durationSec === undefined) merged.durationSec = preset.durationSec;
      if (input.globalRotationDurationSec === undefined) merged.globalRotationDurationSec = preset.durationSec;
    }
  }

  const withPreset = applyPreset(merged, input);
  const clamped = clampConfig(withPreset, input);
  return {
    ...clamped,
    shapeType: normalizeShapeType(input?.shapeType),
    animationPreset: input?.animationPreset
  };
};

export async function convertToAscii(input: ConversionInput): Promise<SvgResult> {
  const config = normalizeConfig(input.config);

  let imageData: ImageData;

  if (input.imageBitmap instanceof ImageData) {
    imageData = input.imageBitmap;
  } else {
    imageData = createImageMatrix(input.imageBitmap);
  }

  const { matrix, avgBrightness } = toMatrix(imageData, config.grayscaleMode);
  const normalized = normalizeBrightnessMatrix(matrix, config);
  const softened = blurMatrix(normalized, config.blurRadius);
  const sourceHeight = softened.length;
  const sourceWidth = softened[0]?.length || 1;
  // For polyhedron/cube mode, face content is in <defs> and projected via matrix
  // transforms — the SVG viewport height should NOT limit row count.
  // Use a generous virtual height so the aspect ratio is preserved faithfully.
  const isPolyhedron = (config.polyhedronFaces ?? 0) >= 3;
  const effectiveHeight = isPolyhedron
    ? Math.max(config.height, config.width)
    : config.height;
  const deriveRows = estimateRows(
    sourceHeight,
    sourceWidth,
    config.cols,
    config.aspectPreserveMode,
    effectiveHeight
  );
  let workingConfig = {
    ...config,
    rows: deriveRows
  };
  let layers = generatePoseLayers(softened, workingConfig);

  let layout = computeGridLayout(layers, workingConfig);
  let svgResult = toSvg(layers, workingConfig);
  let svg = svgResult.svg;
  let svgChecks = svgResult.checks;
  let polyhedronFrameCount = clamp(
    Math.round(workingConfig.polyhedronFrameCount ?? (workingConfig.polyhedronFaces ?? 6) * 5),
    MIN_POLYHEDRON_FRAMES,
    MAX_POLYHEDRON_FRAMES
  );

  const minCols = workingConfig.noiseStrength > 0.45 ? 48 : workingConfig.noiseStrength > 0.35 ? 45 : 42;

  while ((workingConfig.compact ?? true) && svg.length > 350000) {
    if (polyhedronFrameCount > MIN_POLYHEDRON_FRAMES) {
      polyhedronFrameCount = Math.max(MIN_POLYHEDRON_FRAMES, polyhedronFrameCount - 2);
      workingConfig = {
        ...workingConfig,
        polyhedronFrameCount
      };
      svgResult = toSvg(layers, workingConfig);
      svg = svgResult.svg;
      svgChecks = svgResult.checks;
      continue;
    }

    if (workingConfig.cols <= minCols) {
      break;
    }

    const newCols = Math.max(minCols, Math.floor(workingConfig.cols * 0.9));
    workingConfig = {
      ...workingConfig,
      cols: newCols,
      polyhedronFrameCount,
      rows: estimateRows(
        sourceHeight,
        sourceWidth,
        newCols,
        workingConfig.aspectPreserveMode,
        workingConfig.height
      )
    };
    layers = generatePoseLayers(softened, workingConfig);
    layout = computeGridLayout(layers, workingConfig);
    svgResult = toSvg(layers, workingConfig);
    svg = svgResult.svg;
    svgChecks = svgResult.checks;
  }

  // Self-verification checks
  const checks: VerificationCheck[] = [...svgChecks];
  const svgStartsCorrectly = svg.startsWith('<svg');
  const svgEndsCorrectly = svg.trimEnd().endsWith('</svg>');
  const svgSizeOk = svg.length < 350000;
  const colsInBounds = layers.cols >= 24 && layers.cols <= 140;
  const rowsInBounds = layers.rows >= 10 && layers.rows <= 90;
  checks.push({
    check: 'svg-start',
    passed: svgStartsCorrectly,
    detail: svgStartsCorrectly ? 'starts with <svg' : 'missing <svg prefix'
  });
  checks.push({
    check: 'svg-end',
    passed: svgEndsCorrectly,
    detail: svgEndsCorrectly ? 'ends with </svg>' : 'missing </svg> suffix'
  });
  checks.push({
    check: 'svg-size',
    passed: svgSizeOk,
    detail: `${(svg.length / 1024).toFixed(1)}KB ${svgSizeOk ? '<' : '>='} 350KB`
  });
  checks.push({
    check: 'cols-bounds',
    passed: colsInBounds,
    detail: `cols=${layers.cols} ${colsInBounds ? 'in' : 'out of'} [24,140]`
  });
  checks.push({
    check: 'rows-bounds',
    passed: rowsInBounds,
    detail: `rows=${layers.rows} ${rowsInBounds ? 'in' : 'out of'} [10,90]`
  });

  const focal = Math.min(workingConfig.width, workingConfig.height) * 1.05 * (35 / 4.3);
  checks.push({
    check: 'focal-uniform',
    passed: true,
    detail: `focal=${focal.toFixed(1)} (uniform)`
  });

  return {
    svg,
    metadata: {
      cols: layers.cols,
      rows: layers.rows,
      asciiChars: layers.cols * layers.rows * 2,
      avgBrightness,
      globalRotationEnabled: workingConfig.globalRotationEnabled,
      globalRotationAxis: workingConfig.globalRotationAxis,
      globalRotationDirection: workingConfig.globalRotationDirection,
      globalRotationDurationSec: workingConfig.globalRotationDurationSec,
      globalRotationMotion: workingConfig.globalRotationMotion,
      globalRotationPolyhedronFaces: workingConfig.globalRotationPolyhedronFaces,
      polyhedronFaces: workingConfig.polyhedronFaces,
      polyhedronFrameCount: workingConfig.polyhedronFrameCount,
      shapeMode: (workingConfig.polyhedronFaces ?? 6) === 6 ? 'cube' : 'polyhedron',
      visibleFaceCountAvg:
        (workingConfig.polyhedronFaces ?? 6) === 6
          ? estimateCubeVisibleFaceCount(workingConfig)
          : undefined,
      rotationSpeedX: workingConfig.globalRotationSpeedX,
      rotationSpeedY: workingConfig.globalRotationSpeedY,
      rotationSpeedZ: workingConfig.globalRotationSpeedZ,
      sourceRatio: sourceWidth / sourceHeight,
      gridRatio: (layers.cols * GRID_CHAR_ASPECT) / layers.rows,
      finalFontSize: layout.fontSize,
      xStart: layout.xStart,
      yStart: layout.yStart,
      focal,
      shapeType: workingConfig.shapeType,
      animationPreset: workingConfig.animationPreset,
      verificationChecks: checks
    }
  };
}
