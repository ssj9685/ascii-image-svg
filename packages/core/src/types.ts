export type Axis = 'z' | 'x' | 'y' | 'xy' | 'yx';
export type Direction = 'cw' | 'ccw';
export type GlobalRotationMotion = 'continuous' | 'polyhedron';
export type QualityPreset = 'balanced' | 'face' | 'minimalNoise' | 'ultraFine';
export type AspectPreserveMode = 'source' | 'frame' | 'off';
export type CharSetDensity = 'compact' | 'default' | 'dense' | 'fine';
export type ShapeType = 'cube' | 'tetrahedron' | 'octahedron' | 'dodecahedron' | 'icosahedron';

export interface PortraitConfig {
  width: number;
  height: number;
  durationSec: number;
  direction: Direction;
  axis: Axis;
  globalRotationEnabled?: boolean;
  globalRotationSpeedX?: number;
  globalRotationSpeedY?: number;
  globalRotationSpeedZ?: number;
  polyhedronFaces?: number;
  polyhedronFrameCount?: number;
  // Deprecated compatibility path. Prefer globalRotationSpeedX/Y/Z + polyhedronFaces.
  globalRotationAxis?: Axis;
  // Deprecated compatibility path. Prefer signed globalRotationSpeedX/Y/Z.
  globalRotationDirection?: Direction;
  // Deprecated compatibility path. Global rendering now uses polyhedron face simulation.
  globalRotationDurationSec?: number;
  globalRotationMotion?: GlobalRotationMotion;
  globalRotationPolyhedronFaces?: number;
  charSet: string;
  charSetDensity?: CharSetDensity;
  cols: number;
  noiseStrength: number;
  morphBlendMs: number;
  perspective: number;
  loop: 'indefinite' | number;
  grayscaleMode: 'luminosity' | 'average';
  invert: boolean;
  gamma: number;
  contrast: number;
  edgeWeight: number;
  blurRadius: number;
  charDensityBias: number;
  compact?: boolean;
  rows?: number;
  aspectPreserveMode?: AspectPreserveMode;
  qualityPreset?: QualityPreset;
  shapeType?: ShapeType;
  animationPreset?: string;
}

export interface ConversionInput {
  imageBitmap: ImageData | HTMLImageElement;
  config?: Partial<PortraitConfig>;
}

export interface VerificationCheck {
  check: string;
  passed: boolean;
  detail: string;
}

export interface SvgResult {
  svg: string;
  metadata: {
    cols: number;
    rows: number;
    asciiChars: number;
    avgBrightness: number;
    globalRotationEnabled?: boolean;
    globalRotationAxis?: Axis;
    globalRotationDirection?: Direction;
    globalRotationDurationSec?: number;
    globalRotationMotion?: GlobalRotationMotion;
    globalRotationPolyhedronFaces?: number;
    polyhedronFaces?: number;
    polyhedronFrameCount?: number;
    shapeMode?: 'cube' | 'polyhedron';
    visibleFaceCountAvg?: number;
    rotationSpeedX?: number;
    rotationSpeedY?: number;
    rotationSpeedZ?: number;
    sourceRatio?: number;
    gridRatio?: number;
    finalFontSize?: number;
    xStart?: number;
    yStart?: number;
    focal?: number;
    renderDurationMs?: number;
    shapeType?: ShapeType;
    animationPreset?: string;
    verificationChecks?: VerificationCheck[];
  };
}

export interface PoseLayers {
  cols: number;
  rows: number;
  sourceWidth: number;
  sourceHeight: number;
  noise: string[][];
  structure: string[][];
  depth: number[][];
}

export interface ProjectionSample {
  depth: number;
  tx: number;
  ty: number;
  sx: number;
  sy: number;
}
