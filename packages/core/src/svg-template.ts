import { PortraitConfig, PoseLayers, ShapeType, VerificationCheck } from './types';
import { getShapeDefinition, type ShapeDefinition } from './shapes';

const toFixed = (value: number, digits = 3): string =>
  Number.isFinite(value) ? value.toFixed(digits) : '0';

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

const GRID_CHAR_ASPECT = 0.58;
const LINE_HEIGHT_RATIO = 0.92;
const CHAR_WIDTH_FACTOR = 0.6;
const MIN_FONT_SIZE = 6;
const MAX_FONT_SIZE = 24;
const SOURCE_FIT_X = 0.98;
const SOURCE_FIT_Y = 0.94;
const ASPECT_CORR_MIN = 0.85;
const ASPECT_CORR_MAX = 1.2;
const STRUCTURE_OPACITY = 0.86;
const NOISE_OPACITY = 0.09;
const STRUCTURE_OPACITY_BOOSTED = 0.94;
const FACE_NEAR_OPACITY = 0.9;
const FACE_FAR_OPACITY = 0.22;
const FACE_WIREFRAME_STROKE_OPACITY = 0.11;
const FACE_WIREFRAME_STROKE_WIDTH = 0.58;
const STATIC_POSE_AX = -0.48;
const STATIC_POSE_AY = 0.72;
const STATIC_POSE_AZ = 0.18;
const MIN_FACES = 3;
const MAX_FACES = 12;
const MIN_FRAMES = 12;
const MAX_FRAMES = 120;
const TWO_PI = Math.PI * 2;
const RAD_TO_DEG = 180 / Math.PI;
const MATRIX_EPSILON = 1e-6;
const CUBE_RADIUS = 1.02;
const CAMERA_BASE = 35;
const FOCAL_SCALE = 1.05 * (CAMERA_BASE / 4.3);

type Vec3 = { x: number; y: number; z: number };
type EulerMatrix3 = {
  r00: number;
  r01: number;
  r02: number;
  r10: number;
  r11: number;
  r12: number;
  r20: number;
  r21: number;
  r22: number;
};

const CUBE_MESH_DIVISIONS = 6;
const TRIANGLE_EPSILON = 1e-8;

const CUBE_FACE_BASIS: Array<{
  label: string;
  center: Vec3;
  u: Vec3;
  v: Vec3;
  n: Vec3;
  cornerVertexIds: [number, number, number, number];
}> = [
  {
    label: '+X',
    center: { x: 1, y: 0, z: 0 },
    u: { x: 0, y: 0, z: -1 },
    v: { x: 0, y: 1, z: 0 },
    n: { x: 1, y: 0, z: 0 },
    cornerVertexIds: [5, 1, 2, 6]
  },
  {
    label: '-X',
    center: { x: -1, y: 0, z: 0 },
    u: { x: 0, y: 0, z: 1 },
    v: { x: 0, y: 1, z: 0 },
    n: { x: -1, y: 0, z: 0 },
    cornerVertexIds: [0, 4, 7, 3]
  },
  {
    label: '+Y',
    center: { x: 0, y: 1, z: 0 },
    u: { x: 1, y: 0, z: 0 },
    v: { x: 0, y: 0, z: 1 },
    n: { x: 0, y: 1, z: 0 },
    cornerVertexIds: [3, 2, 6, 7]
  },
  {
    label: '-Y',
    center: { x: 0, y: -1, z: 0 },
    u: { x: 1, y: 0, z: 0 },
    v: { x: 0, y: 0, z: -1 },
    n: { x: 0, y: -1, z: 0 },
    cornerVertexIds: [4, 5, 1, 0]
  },
  {
    label: '+Z',
    center: { x: 0, y: 0, z: 1 },
    u: { x: 1, y: 0, z: 0 },
    v: { x: 0, y: 1, z: 0 },
    n: { x: 0, y: 0, z: 1 },
    cornerVertexIds: [4, 5, 6, 7]
  },
  {
    label: '-Z',
    center: { x: 0, y: 0, z: -1 },
    u: { x: -1, y: 0, z: 0 },
    v: { x: 0, y: 1, z: 0 },
    n: { x: 0, y: 0, z: -1 },
    cornerVertexIds: [1, 0, 3, 2]
  }
];

const CUBE_VERTICES: Vec3[] = [
  { x: -1, y: -1, z: -1 },
  { x: 1, y: -1, z: -1 },
  { x: 1, y: 1, z: -1 },
  { x: -1, y: 1, z: -1 },
  { x: -1, y: -1, z: 1 },
  { x: 1, y: -1, z: 1 },
  { x: 1, y: 1, z: 1 },
  { x: -1, y: 1, z: 1 }
];

const CUBE_EDGES: Array<[number, number]> = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 4],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7]
];

const escapeText = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const buildUniformKeyTimes = (count: number): string => {
  const step = 1 / count;
  const times = Array.from({ length: count + 1 }, (_, idx) => toFixed(idx * step, 4));
  return times.join(';');
};

const firstSeriesValue = (series: string, fallback: string): string => {
  const first = series.split(';')[0]?.trim();
  return first && first.length ? first : fallback;
};

const parseMatrixTuple = (value: string): [number, number, number, number, number, number] => {
  const values = value
    .split(/[\s,]+/)
    .map((part) => Number(part))
    .filter((part) => Number.isFinite(part));
  if (values.length !== 6) {
    return [1, 0, 0, 1, 0, 0];
  }
  return [
    values[0] ?? 1,
    values[1] ?? 0,
    values[2] ?? 0,
    values[3] ?? 1,
    values[4] ?? 0,
    values[5] ?? 0
  ];
};

const unwrapAngle = (next: number, previous: number | null): number => {
  if (!Number.isFinite(next)) {
    return 0;
  }
  if (!Number.isFinite(previous ?? Number.NaN)) {
    return next;
  }

  let adjusted = next;
  while (adjusted - (previous as number) > 180) {
    adjusted -= 360;
  }
  while (adjusted - (previous as number) < -180) {
    adjusted += 360;
  }
  return adjusted;
};

const normalizeVec2 = (x: number, y: number, fallbackX: number, fallbackY: number): [number, number] => {
  const len = Math.hypot(x, y);
  if (len > MATRIX_EPSILON) {
    return [x / len, y / len];
  }
  return [fallbackX, fallbackY];
};

type TransformComponents = {
  tx: number;
  ty: number;
  rotateDeg: number;
  sx: number;
  sy: number;
  skewDeg: number;
};

type TransformComponentSeries = {
  translateValues: string;
  rotateValues: string;
  scaleValues: string;
  skewValues: string;
  firstTranslate: string;
  firstRotate: string;
  firstScale: string;
  firstSkew: string;
};

const decomposeMatrix = (value: string): TransformComponents => {
  const [a, b, c, d, e, f] = parseMatrixTuple(value);
  const tx = Number.isFinite(e) ? e : 0;
  const ty = Number.isFinite(f) ? f : 0;

  const r = Math.hypot(a, b);

  if (r < MATRIX_EPSILON) {
    return { tx, ty, rotateDeg: 0, sx: 0, sy: 0, skewDeg: 0 };
  }

  const rotateDeg = Math.atan2(b, a) * RAD_TO_DEG;
  const sx = r;
  const det = a * d - b * c;
  const sy = det / r;
  const skewRad = Math.atan2(a * c + b * d, a * a + b * b);
  const skewDeg = skewRad * RAD_TO_DEG;

  return {
    tx,
    ty,
    rotateDeg: Number.isFinite(rotateDeg) ? rotateDeg : 0,
    sx: Number.isFinite(sx) ? sx : 1,
    sy: Number.isFinite(sy) ? sy : 1,
    skewDeg: Number.isFinite(skewDeg) ? skewDeg : 0
  };
};

const buildTransformComponentSeries = (series: string): TransformComponentSeries => {
  const frames = series
    .split(';')
    .map((value) => value.trim())
    .filter((value) => value.length > 0);

  if (!frames.length) {
    return {
      translateValues: '0 0',
      rotateValues: '0',
      scaleValues: '1 1',
      skewValues: '0',
      firstTranslate: '0 0',
      firstRotate: '0',
      firstScale: '1 1',
      firstSkew: '0'
    };
  }

  const translate: string[] = [];
  const rotate: string[] = [];
  const scale: string[] = [];
  const skew: string[] = [];
  let previousRotate: number | null = null;
  let previousSkew: number | null = null;

  for (const frame of frames) {
    const components = decomposeMatrix(frame);
    const smoothRotate = unwrapAngle(components.rotateDeg, previousRotate);
    const smoothSkew = unwrapAngle(components.skewDeg, previousSkew);
    previousRotate = smoothRotate;
    previousSkew = smoothSkew;
    translate.push(`${toFixed(components.tx, 2)} ${toFixed(components.ty, 2)}`);
    rotate.push(toFixed(smoothRotate, 2));
    scale.push(`${toFixed(components.sx, 3)} ${toFixed(components.sy, 3)}`);
    skew.push(toFixed(smoothSkew, 2));
  }

  const firstTranslate = translate[0] ?? '0 0';
  const firstRotate = rotate[0] ?? '0';
  const firstScale = scale[0] ?? '1 1';
  const firstSkew = skew[0] ?? '0';

  return {
    translateValues: translate.join(';'),
    rotateValues: rotate.join(';'),
    scaleValues: scale.join(';'),
    skewValues: skew.join(';'),
    firstTranslate,
    firstRotate,
    firstScale,
    firstSkew
  };
};

const clampFaces = (config: PortraitConfig): number =>
  clamp(
    Math.round(config.polyhedronFaces ?? config.globalRotationPolyhedronFaces ?? 6),
    MIN_FACES,
    MAX_FACES
  );

const clampFrameCount = (config: PortraitConfig, faces: number): number =>
  clamp(Math.round(config.polyhedronFrameCount ?? (faces === 6 ? 72 : faces * 5)), MIN_FRAMES, MAX_FRAMES);

const getLoopValue = (loop: PortraitConfig['loop']): string =>
  loop === 'indefinite' ? 'indefinite' : String(loop);

export interface SvgGridLayout {
  fontSize: number;
  xStart: number;
  yStart: number;
  rowStep: number;
  charWidth: number;
  cellWidth: number;
  sourceAspect: number;
  gridAspect: number;
  aspectCorrection: number;
}

export const computeGridLayout = (
  layers: PoseLayers,
  config: PortraitConfig
): SvgGridLayout => {
  const rows = Math.max(1, layers.rows);
  const cols = Math.max(1, layers.cols);
  const sourceAspect =
    layers.sourceWidth > 0 && layers.sourceHeight > 0
      ? layers.sourceWidth / layers.sourceHeight
      : 0;

  // For polyhedron/cube mode, face content is in <defs> and projected via matrix —
  // use virtual dimensions that preserve the source aspect ratio for font sizing.
  const isPolyhedron = (config.polyhedronFaces ?? 0) >= 3;
  const effectiveWidth = isPolyhedron ? Math.max(config.width, config.height) : config.width;
  const effectiveHeight = isPolyhedron ? Math.max(config.width, config.height) : config.height;

  const fontFromHeight = (effectiveHeight * SOURCE_FIT_Y / rows) * LINE_HEIGHT_RATIO;
  const fontFromWidth = effectiveWidth * SOURCE_FIT_X / (cols * GRID_CHAR_ASPECT);
  const fontSize = clamp(Math.min(fontFromHeight, fontFromWidth), MIN_FONT_SIZE, MAX_FONT_SIZE);
  const rowStep = fontSize;
  const charWidth = fontSize * CHAR_WIDTH_FACTOR;
  const cellWidth = fontSize * GRID_CHAR_ASPECT;
  const xStart = (config.width - cellWidth * cols) / 2;
  const yStart = (config.height - rowStep * rows) / 2;
  const gridAspect = (cellWidth * cols) / (rowStep * rows);

  const aspectCorrection =
    config.aspectPreserveMode === 'source' && sourceAspect > 0
      ? clamp(sourceAspect / Math.max(0.0001, gridAspect), ASPECT_CORR_MIN, ASPECT_CORR_MAX)
      : 1;

  return {
    fontSize,
    xStart,
    yStart,
    rowStep,
    charWidth,
    cellWidth,
    sourceAspect,
    gridAspect,
    aspectCorrection
  };
};

const renderRowsCentered = (
  rows: string[][],
  layout: SvgGridLayout,
  faceWidth: number,
  faceHeight: number
): string => {
  let output = '';
  const x = -faceWidth / 2;
  const yBase = -faceHeight / 2;
  for (let row = 0; row < rows.length; row += 1) {
    const y = yBase + row * layout.rowStep + layout.rowStep * 0.5;
    output += `\n        <text x="${toFixed(x, 2)}" y="${toFixed(y, 2)}" dominant-baseline="middle">${escapeText((rows[row] || []).join(''))}</text>`;
  }
  return output;
};

const renderAsciiFaceContent = (layers: PoseLayers, layout: SvgGridLayout): string => {
  const faceWidth = layout.cellWidth * Math.max(1, layers.cols);
  const faceHeight = layout.rowStep * Math.max(1, layers.rows);
  const noiseRows = renderRowsCentered(layers.noise, layout, faceWidth, faceHeight);
  const structureRows = renderRowsCentered(layers.structure, layout, faceWidth, faceHeight);
  return `
      <g opacity="${toFixed(NOISE_OPACITY, 3)}">${noiseRows}
      </g>
      <g opacity="${toFixed(STRUCTURE_OPACITY_BOOSTED, 3)}">${structureRows}
      </g>`;
};

const buildEulerMatrix = (ax: number, ay: number, az: number): EulerMatrix3 => {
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

const rotateVec = (m: EulerMatrix3, v: Vec3): Vec3 => ({
  x: m.r00 * v.x + m.r01 * v.y + m.r02 * v.z,
  y: m.r10 * v.x + m.r11 * v.y + m.r12 * v.z,
  z: m.r20 * v.x + m.r21 * v.y + m.r22 * v.z
});

const addVec = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const scaleVec = (v: Vec3, s: number): Vec3 => ({ x: v.x * s, y: v.y * s, z: v.z * s });
const projectPoint = (
  point: Vec3,
  cx: number,
  cy: number,
  focal: number,
  cameraZ: number
): { x: number; y: number } => {
  const denom = Math.max(0.8, cameraZ - point.z);
  const scale = focal / denom;
  return {
    x: cx + point.x * scale,
    y: cy - point.y * scale
  };
};

const buildCubeFaceSampleFromAngles = (
  config: PortraitConfig,
  width: number,
  height: number,
  faceWidth: number,
  faceHeight: number,
  face: (typeof CUBE_FACE_BASIS)[number],
  ax: number,
  ay: number,
  az: number
): { matrix: string; opacity: number; visible: number; depth: number } => {
  const rot = buildEulerMatrix(ax, ay, az);
  const n = rotateVec(rot, face.n);

  const lift = clamp(config.perspective, 0.2, 3);
  const cubeRadius = CUBE_RADIUS;
  const cameraZ = CAMERA_BASE + (1.1 - lift) * 0.5;
  const focal = Math.min(width, height) * FOCAL_SCALE;
  const cx = width / 2;
  const cy = height / 2;

  // Project all 4 face corners and solve a least-squares affine transform.
  // This distributes perspective residual evenly across all corners
  // (max error ≈ residual/4 vs residual for a 3-corner exact solve).
  // Corner ordering: 0=TL(-u-v), 1=TR(+u-v), 2=BR(+u+v), 3=BL(-u+v)
  const c0 = addVec(addVec(face.center, scaleVec(face.u, -1)), scaleVec(face.v, -1));
  const c1 = addVec(addVec(face.center, scaleVec(face.u, 1)), scaleVec(face.v, -1));
  const c2 = addVec(addVec(face.center, scaleVec(face.u, 1)), scaleVec(face.v, 1));
  const c3 = addVec(addVec(face.center, scaleVec(face.u, -1)), scaleVec(face.v, 1));

  const w0 = scaleVec(rotateVec(rot, c0), cubeRadius);
  const w1 = scaleVec(rotateVec(rot, c1), cubeRadius);
  const w2 = scaleVec(rotateVec(rot, c2), cubeRadius);
  const w3 = scaleVec(rotateVec(rot, c3), cubeRadius);

  const p0 = projectPoint(w0, cx, cy, focal, cameraZ);
  const p1 = projectPoint(w1, cx, cy, focal, cameraZ);
  const p2 = projectPoint(w2, cx, cy, focal, cameraZ);
  const p3 = projectPoint(w3, cx, cy, focal, cameraZ);

  // Closed-form least-squares affine for 4 symmetric source corners
  // Source: (-fW/2,-fH/2), (fW/2,-fH/2), (fW/2,fH/2), (-fW/2,fH/2)
  const fW = Math.max(1, faceWidth);
  const fH = Math.max(1, faceHeight);
  const a = ((p1.x + p2.x) - (p0.x + p3.x)) / (2 * fW);
  const b = ((p1.y + p2.y) - (p0.y + p3.y)) / (2 * fW);
  const c_val = ((p2.x + p3.x) - (p0.x + p1.x)) / (2 * fH);
  const d = ((p2.y + p3.y) - (p0.y + p1.y)) / (2 * fH);
  const e = (p0.x + p1.x + p2.x + p3.x) / 4;
  const f = (p0.y + p1.y + p2.y + p3.y) / 4;

  const centerW = scaleVec(rotateVec(rot, face.center), cubeRadius);
  const cutoff = -0.1;
  const visibleFactor = clamp((n.z - cutoff) / (1 - cutoff), 0, 1);
  const depthNorm = clamp((centerW.z + cubeRadius) / (2 * cubeRadius), 0, 1);
  const opacity = clamp(
    FACE_FAR_OPACITY + visibleFactor * 0.88 + depthNorm * 0.05,
    FACE_FAR_OPACITY,
    FACE_NEAR_OPACITY
  );

  return {
    matrix: `${toFixed(a, 4)} ${toFixed(b, 4)} ${toFixed(c_val, 4)} ${toFixed(d, 4)} ${toFixed(e, 2)} ${toFixed(f, 2)}`,
    opacity,
    visible: visibleFactor > 0.03 ? 1 : 0,
    depth: centerW.z
  };
};

const buildCubeFaceSample = (
  config: PortraitConfig,
  width: number,
  height: number,
  faceWidth: number,
  faceHeight: number,
  phase: number,
  face: (typeof CUBE_FACE_BASIS)[number]
): { matrix: string; opacity: number; visible: number; depth: number } => {
  const speedX = config.globalRotationSpeedX ?? 0;
  const speedY = config.globalRotationSpeedY ?? 0;
  const speedZ = config.globalRotationSpeedZ ?? 0;
  const ax = TWO_PI * speedX * phase;
  const ay = TWO_PI * speedY * phase;
  const az = TWO_PI * speedZ * phase;
  return buildCubeFaceSampleFromAngles(
    config,
    width,
    height,
    faceWidth,
    faceHeight,
    face,
    ax,
    ay,
    az
  );
};

const buildCubeFaceSeries = (
  config: PortraitConfig,
  width: number,
  height: number,
  faceWidth: number,
  faceHeight: number,
  frameCount: number,
  face: (typeof CUBE_FACE_BASIS)[number]
): { matrixValues: string; opacityValues: string; visibleCount: number } => {
  const matrixValues: string[] = [];
  const opacityValues: string[] = [];
  let visibleCount = 0;

  for (let idx = 0; idx <= frameCount; idx += 1) {
    const phase = idx === frameCount ? 0 : idx / frameCount;
    const sample = buildCubeFaceSample(config, width, height, faceWidth, faceHeight, phase, face);
    matrixValues.push(sample.matrix);
    opacityValues.push(toFixed(sample.opacity, 3));
    if (idx < frameCount) {
      visibleCount += sample.visible;
    }
  }

  return {
    matrixValues: matrixValues.join(';'),
    opacityValues: opacityValues.join(';'),
    visibleCount
  };
};

type Vec2 = { x: number; y: number };

type CubeFrameTriangle = {
  clipId: string;
  points: string;
  matrix: string;
};

type CubeFrameFace = {
  label: string;
  depth: number;
  opacity: number;
  vertexIds: string;
  corners: string;
  triangles: CubeFrameTriangle[];
};

type CubeFrameSnapshot = {
  vertices: string;
  wireframePath: string;
  faces: CubeFrameFace[];
};

const formatPoint = (point: Vec2, digits = 3): string => `${toFixed(point.x, digits)},${toFixed(point.y, digits)}`;

const serializePoints = (points: Vec2[]): string => points.map((point) => formatPoint(point)).join(';');

const buildOneHotFrameValues = (frameCount: number, activeFrame: number): string => {
  const count = Math.max(1, frameCount);
  const values: string[] = [];
  for (let idx = 0; idx <= count; idx += 1) {
    values.push(idx % count === activeFrame ? '1' : '0');
  }
  return values.join(';');
};

/**
 * Build plateau-style keyTimes/values for a single frame's opacity animation.
 * Each frame holds opacity=1 for its entire active period with near-instant
 * transitions (~6ms at 6s duration) that eliminate ghosting while remaining
 * technically `calcMode="linear"` for smooth rendering.
 */
const PLATEAU_TRANSITION = 0.001;
const buildPlateauFrameAnimation = (
  frameCount: number,
  activeFrame: number
): { keyTimes: string; values: string } => {
  const n = Math.max(2, frameCount);
  const tStart = activeFrame / n;
  const tEnd = (activeFrame + 1) / n;
  const eps = PLATEAU_TRANSITION;

  const kt: number[] = [];
  const vl: number[] = [];

  if (activeFrame === 0) {
    // Frame 0: visible from t=0 to t=1/n, then off
    kt.push(0, tEnd - eps, tEnd, 1);
    vl.push(1, 1, 0, 0);
  } else if (activeFrame === n - 1) {
    // Last frame: off until (n-1)/n, then visible until 1-eps, then off at 1 (loop-clean)
    kt.push(0, tStart, tStart + eps, 1 - eps, 1);
    vl.push(0, 0, 1, 1, 0);
  } else {
    // Middle frame: off, ramp up at tStart, plateau, ramp down at tEnd, off
    kt.push(0, tStart, tStart + eps, tEnd - eps, tEnd, 1);
    vl.push(0, 0, 1, 1, 0, 0);
  }

  return {
    keyTimes: kt.map((t) => toFixed(clamp(t, 0, 1), 4)).join(';'),
    values: vl.join(';')
  };
};

const solveTriangleAffine = (
  source: [Vec2, Vec2, Vec2],
  target: [Vec2, Vec2, Vec2]
): [number, number, number, number, number, number] | null => {
  const [s1, s2, s3] = source;
  const [t1, t2, t3] = target;
  const denom = s1.x * (s2.y - s3.y) + s2.x * (s3.y - s1.y) + s3.x * (s1.y - s2.y);
  if (!Number.isFinite(denom) || Math.abs(denom) < TRIANGLE_EPSILON) {
    return null;
  }

  const a = (t1.x * (s2.y - s3.y) + t2.x * (s3.y - s1.y) + t3.x * (s1.y - s2.y)) / denom;
  const c = (t1.x * (s3.x - s2.x) + t2.x * (s1.x - s3.x) + t3.x * (s2.x - s1.x)) / denom;
  const e =
    (t1.x * (s2.x * s3.y - s3.x * s2.y) +
      t2.x * (s3.x * s1.y - s1.x * s3.y) +
      t3.x * (s1.x * s2.y - s2.x * s1.y)) /
    denom;

  const b = (t1.y * (s2.y - s3.y) + t2.y * (s3.y - s1.y) + t3.y * (s1.y - s2.y)) / denom;
  const d = (t1.y * (s3.x - s2.x) + t2.y * (s1.x - s3.x) + t3.y * (s2.x - s1.x)) / denom;
  const f =
    (t1.y * (s2.x * s3.y - s3.x * s2.y) +
      t2.y * (s3.x * s1.y - s1.x * s3.y) +
      t3.y * (s1.x * s2.y - s2.x * s1.y)) /
    denom;

  const values = [a, b, c, d, e, f];
  if (!values.every((value) => Number.isFinite(value))) {
    return null;
  }

  return [a, b, c, d, e, f];
};

const buildWireframePathFromProjected = (projected: Vec2[]): string => {
  const commands: string[] = [];
  for (const [from, to] of CUBE_EDGES) {
    const p1 = projected[from];
    const p2 = projected[to];
    commands.push(`M ${toFixed(p1.x, 3)} ${toFixed(p1.y, 3)} L ${toFixed(p2.x, 3)} ${toFixed(p2.y, 3)}`);
  }
  return commands.join(' ');
};

const buildCubeFrameSnapshot = (
  config: PortraitConfig,
  width: number,
  height: number,
  faceWidth: number,
  faceHeight: number,
  ax: number,
  ay: number,
  az: number,
  frameIndex: number
): CubeFrameSnapshot => {
  const rot = buildEulerMatrix(ax, ay, az);
  const lift = clamp(config.perspective, 0.2, 3);
  const cubeRadius = CUBE_RADIUS;
  const cameraZ = CAMERA_BASE + (1.1 - lift) * 0.5;
  const focal = Math.min(width, height) * FOCAL_SCALE;

  const projectedVertices = CUBE_VERTICES.map((vertex) =>
    projectPoint(scaleVec(rotateVec(rot, vertex), cubeRadius), width / 2, height / 2, focal, cameraZ)
  );

  const faces = CUBE_FACE_BASIS.map((face) => {
    const center = rotateVec(rot, face.center);
    const normal = rotateVec(rot, face.n);
    const centerW = scaleVec(center, cubeRadius);
    const cutoff = -0.1;
    const visibleFactor = clamp((normal.z - cutoff) / (1 - cutoff), 0, 1);
    const depthNorm = clamp((centerW.z + cubeRadius) / (2 * cubeRadius), 0, 1);
    const opacity = clamp(
      FACE_FAR_OPACITY + visibleFactor * 0.88 + depthNorm * 0.05,
      FACE_FAR_OPACITY,
      FACE_NEAR_OPACITY
    );
    const shouldRenderMesh = visibleFactor > 0.02;

    const faceToken = face.label
      .replace(/\+/g, 'p')
      .replace(/-/g, 'n')
      .replace(/[^a-z0-9]/gi, '_');
    const triangles: CubeFrameTriangle[] = [];
    if (shouldRenderMesh) {
      const grid: Array<Array<{ source: Vec2; target: Vec2 }>> = [];
      for (let row = 0; row <= CUBE_MESH_DIVISIONS; row += 1) {
        const rowItems: Array<{ source: Vec2; target: Vec2 }> = [];
        const t = -1 + (2 * row) / CUBE_MESH_DIVISIONS;
        for (let col = 0; col <= CUBE_MESH_DIVISIONS; col += 1) {
          const s = -1 + (2 * col) / CUBE_MESH_DIVISIONS;
          const local = addVec(addVec(face.center, scaleVec(face.u, s)), scaleVec(face.v, t));
          const world = scaleVec(rotateVec(rot, local), cubeRadius);
          const projected = projectPoint(world, width / 2, height / 2, focal, cameraZ);
          rowItems.push({
            source: {
              x: (s * faceWidth) / 2,
              y: (t * faceHeight) / 2
            },
            target: projected
          });
        }
        grid.push(rowItems);
      }

      for (let row = 0; row < CUBE_MESH_DIVISIONS; row += 1) {
        for (let col = 0; col < CUBE_MESH_DIVISIONS; col += 1) {
          const p00 = grid[row]?.[col];
          const p10 = grid[row]?.[col + 1];
          const p11 = grid[row + 1]?.[col + 1];
          const p01 = grid[row + 1]?.[col];
          if (!p00 || !p10 || !p11 || !p01) {
            continue;
          }

          const triPairs: Array<{
            idSuffix: string;
            source: [Vec2, Vec2, Vec2];
            target: [Vec2, Vec2, Vec2];
          }> = [
            {
              idSuffix: 'a',
              source: [p00.source, p10.source, p11.source],
              target: [p00.target, p10.target, p11.target]
            },
            {
              idSuffix: 'b',
              source: [p00.source, p11.source, p01.source],
              target: [p00.target, p11.target, p01.target]
            }
          ];

          for (const tri of triPairs) {
            const [t1, t2, t3] = tri.target;
            const targetArea = Math.abs((t2.x - t1.x) * (t3.y - t1.y) - (t3.x - t1.x) * (t2.y - t1.y));
            if (!Number.isFinite(targetArea) || targetArea < TRIANGLE_EPSILON) {
              continue;
            }
            const affine = solveTriangleAffine(tri.source, tri.target);
            if (!affine) {
              continue;
            }
            if (affine.some((value) => Math.abs(value) > 10000)) {
              continue;
            }
            triangles.push({
              clipId: `cube_f${frameIndex}_${faceToken}_${row}_${col}_${tri.idSuffix}`,
              points: `${formatPoint(t1)} ${formatPoint(t2)} ${formatPoint(t3)}`,
              matrix: affine.map((value, i) => toFixed(value, i < 4 ? 3 : 2)).join(' ')
            });
          }
        }
      }
    }

    const corners = face.cornerVertexIds.map((index) => projectedVertices[index]).filter(Boolean);

    return {
      label: face.label,
      depth: centerW.z,
      opacity,
      vertexIds: face.cornerVertexIds.join(','),
      corners: corners.length ? corners.map((point) => formatPoint(point)).join(';') : '',
      triangles
    };
  });

  faces.sort((lhs, rhs) => lhs.depth - rhs.depth);

  return {
    vertices: serializePoints(projectedVertices),
    wireframePath: buildWireframePathFromProjected(projectedVertices),
    faces
  };
};

const buildWireframePathFromAngles = (
  config: PortraitConfig,
  width: number,
  height: number,
  ax: number,
  ay: number,
  az: number
): string => {
  const rot = buildEulerMatrix(ax, ay, az);
  const lift = clamp(config.perspective, 0.2, 3);
  const cubeRadius = CUBE_RADIUS;
  const cameraZ = CAMERA_BASE + (1.1 - lift) * 0.5;
  const focal = Math.min(width, height) * FOCAL_SCALE;

  const projected = CUBE_VERTICES.map((vertex) =>
    projectPoint(scaleVec(rotateVec(rot, vertex), cubeRadius), width / 2, height / 2, focal, cameraZ)
  );

  const commands: string[] = [];
  for (const [from, to] of CUBE_EDGES) {
    const p1 = projected[from];
    const p2 = projected[to];
    commands.push(`M ${toFixed(p1.x, 3)} ${toFixed(p1.y, 3)} L ${toFixed(p2.x, 3)} ${toFixed(p2.y, 3)}`);
  }

  return commands.join(' ');
};

const buildWireframePathSeries = (
  config: PortraitConfig,
  width: number,
  height: number,
  frameCount: number
): string => {
  const speedX = config.globalRotationSpeedX ?? 0;
  const speedY = config.globalRotationSpeedY ?? 0;
  const speedZ = config.globalRotationSpeedZ ?? 0;
  const values: string[] = [];
  for (let idx = 0; idx <= frameCount; idx += 1) {
    const phase = idx === frameCount ? 0 : idx / frameCount;
    const ax = TWO_PI * speedX * phase;
    const ay = TWO_PI * speedY * phase;
    const az = TWO_PI * speedZ * phase;
    values.push(buildWireframePathFromAngles(config, width, height, ax, ay, az));
  }
  return values.join(';');
};

const buildCubeStaticFaces = (
  config: PortraitConfig,
  width: number,
  height: number,
  faceWidth: number,
  faceHeight: number
): Array<{ label: string; matrix: string; opacity: number; depth: number }> => {
  const samples = CUBE_FACE_BASIS.map((face) => {
    const sample = buildCubeFaceSampleFromAngles(
      config,
      width,
      height,
      faceWidth,
      faceHeight,
      face,
      STATIC_POSE_AX,
      STATIC_POSE_AY,
      STATIC_POSE_AZ
    );
    return {
      label: face.label,
      matrix: sample.matrix,
      opacity: sample.opacity,
      depth: sample.depth
    };
  });

  samples.sort((a, b) => a.depth - b.depth);
  return samples;
};

const renderCube = (
  config: PortraitConfig,
  width: number,
  height: number,
  duration: string,
  repeat: string,
  frameCount: number,
  faceWidth: number,
  faceHeight: number
): string => {
  if (!config.globalRotationEnabled) {
    const staticFaces = buildCubeStaticFaces(config, width, height, faceWidth, faceHeight);
    const staticWireD = buildWireframePathFromAngles(
      config,
      width,
      height,
      STATIC_POSE_AX,
      STATIC_POSE_AY,
      STATIC_POSE_AZ
    );
    let output = '\n      <g data-shape="cube" data-cube-pose="static-3face">';
    for (const face of staticFaces) {
      output += `
        <g data-cube-face="${face.label}" opacity="${toFixed(face.opacity, 3)}">
          <g transform="matrix(${face.matrix})">
            <use href="#ascii-face" xlink:href="#ascii-face" />
            <rect x="${toFixed(-faceWidth / 2, 2)}" y="${toFixed(-faceHeight / 2, 2)}" width="${toFixed(faceWidth, 2)}" height="${toFixed(faceHeight, 2)}" fill="none" stroke="#fff" stroke-opacity="${toFixed(FACE_WIREFRAME_STROKE_OPACITY, 3)}" stroke-width="${toFixed(FACE_WIREFRAME_STROKE_WIDTH, 2)}" />
          </g>
        </g>`;
    }
    output += `
        <path data-cube-wireframe="static" d="${staticWireD}" fill="none" stroke="#fff" stroke-opacity="${toFixed(FACE_WIREFRAME_STROKE_OPACITY, 3)}" stroke-width="${toFixed(FACE_WIREFRAME_STROKE_WIDTH, 2)}" />`;
    output += '\n      </g>';
    return output;
  }

  // Per-face SMIL animateTransform: only 6 <use> elements (not 6×frameCount).
  // The browser interpolates decomposed transforms (translate/rotate/scale/skewX)
  // at 60fps between keyframes. With 72 keyframes, inter-keyframe vertex drift is
  // ~1px (proportional to angle_change², which shrinks quadratically with keyframe count).
  const keyTimes = buildUniformKeyTimes(frameCount);
  const wireframeValues = buildWireframePathSeries(config, width, height, frameCount);
  const firstWireframe = firstSeriesValue(wireframeValues, '');

  let output = '\n      <g data-shape="cube">';

  for (const face of CUBE_FACE_BASIS) {
    const series = buildCubeFaceSeries(config, width, height, faceWidth, faceHeight, frameCount, face);
    const transformComponents = buildTransformComponentSeries(series.matrixValues);
    const firstOpacity = firstSeriesValue(series.opacityValues, toFixed(FACE_FAR_OPACITY, 3));
    output += `
        <g data-cube-face="${face.label}" opacity="${firstOpacity}">
          <animate attributeName="opacity" dur="${duration}" repeatCount="${repeat}" values="${series.opacityValues}" keyTimes="${keyTimes}" calcMode="linear" fill="freeze" />
          <g transform="translate(${transformComponents.firstTranslate})">
            <animateTransform attributeName="transform" type="translate" dur="${duration}" repeatCount="${repeat}" values="${transformComponents.translateValues}" keyTimes="${keyTimes}" calcMode="linear" fill="freeze" />
            <g transform="rotate(${transformComponents.firstRotate})">
              <animateTransform attributeName="transform" type="rotate" dur="${duration}" repeatCount="${repeat}" values="${transformComponents.rotateValues}" keyTimes="${keyTimes}" calcMode="linear" fill="freeze" />
              <g transform="scale(${transformComponents.firstScale})">
                <animateTransform attributeName="transform" type="scale" dur="${duration}" repeatCount="${repeat}" values="${transformComponents.scaleValues}" keyTimes="${keyTimes}" calcMode="linear" fill="freeze" />
                <g transform="skewX(${transformComponents.firstSkew})">
                  <animateTransform attributeName="transform" type="skewX" dur="${duration}" repeatCount="${repeat}" values="${transformComponents.skewValues}" keyTimes="${keyTimes}" calcMode="linear" fill="freeze" />
                  <use href="#ascii-face" xlink:href="#ascii-face" />
                  <rect x="${toFixed(-faceWidth / 2, 2)}" y="${toFixed(-faceHeight / 2, 2)}" width="${toFixed(faceWidth, 2)}" height="${toFixed(faceHeight, 2)}" fill="none" stroke="#fff" stroke-opacity="${toFixed(FACE_WIREFRAME_STROKE_OPACITY, 3)}" stroke-width="${toFixed(FACE_WIREFRAME_STROKE_WIDTH, 2)}" />
                </g>
              </g>
            </g>
          </g>
        </g>`;
  }

  output += `
        <path data-cube-wireframe="animated" d="${firstWireframe}" fill="none" stroke="#fff" stroke-opacity="${toFixed(FACE_WIREFRAME_STROKE_OPACITY, 3)}" stroke-width="${toFixed(FACE_WIREFRAME_STROKE_WIDTH, 2)}">
          <animate attributeName="d" dur="${duration}" repeatCount="${repeat}" values="${wireframeValues}" keyTimes="${keyTimes}" calcMode="linear" fill="freeze" />
        </path>`;
  output += '\n      </g>';
  return output;
};

const buildPanelFaceSample = (
  config: PortraitConfig,
  width: number,
  height: number,
  phase: number,
  faceIndex: number,
  faces: number
): { matrix: string; depth: number } => {
  const basePhase = (faceIndex / faces) * TWO_PI;
  const speedX = config.globalRotationSpeedX ?? 0;
  const speedY = config.globalRotationSpeedY ?? 1;
  const speedZ = config.globalRotationSpeedZ ?? 0;
  const ax = TWO_PI * speedX * phase;
  const ay = TWO_PI * speedY * phase + basePhase;
  const az = TWO_PI * speedZ * phase;
  const rot = buildEulerMatrix(ax, ay, az);

  const ux = rot.r00;
  const uy = rot.r10;
  const vx = rot.r01;
  const vy = rot.r11;
  const nx = rot.r02;
  const ny = rot.r12;
  const nz = rot.r22;

  const lift = clamp(config.perspective, 0.2, 3);
  const camera = 3.1;
  const depthRadius = 1.15;
  const depth = nz * depthRadius;
  const denom = Math.max(0.5, camera - depth * lift * 0.72);
  const scale = clamp(camera / denom, 0.52, 1.45);

  const a = ux * scale;
  const b = uy * scale;
  const c = vx * scale;
  const d = vy * scale;
  const tx = width / 2 + nx * width * 0.13 * scale;
  const ty = height / 2 + ny * height * 0.2 * scale;
  const e = clamp(tx, -width * 0.35, width * 1.35);
  const f = clamp(ty, -height * 0.35, height * 1.35);

  return {
    matrix: `${toFixed(a, 3)} ${toFixed(b, 3)} ${toFixed(c, 3)} ${toFixed(d, 3)} ${toFixed(e, 2)} ${toFixed(f, 2)}`,
    depth
  };
};

const buildPanelFaceSeries = (
  config: PortraitConfig,
  width: number,
  height: number,
  faceIndex: number,
  faces: number,
  frameCount: number
): { matrixValues: string; opacityValues: string } => {
  const matrixValues: string[] = [];
  const opacityValues: string[] = [];

  for (let idx = 0; idx <= frameCount; idx += 1) {
    const phase = idx === frameCount ? 0 : idx / frameCount;
    const sample = buildPanelFaceSample(config, width, height, phase, faceIndex, faces);
    matrixValues.push(sample.matrix);
    const depthNorm = clamp((sample.depth + 1.2) / 2.4, 0, 1);
    const opacity = FACE_FAR_OPACITY + depthNorm * (FACE_NEAR_OPACITY - FACE_FAR_OPACITY);
    opacityValues.push(toFixed(opacity, 3));
  }

  return {
    matrixValues: matrixValues.join(';'),
    opacityValues: opacityValues.join(';')
  };
};

const renderPolyhedron = (
  config: PortraitConfig,
  width: number,
  height: number,
  duration: string,
  repeat: string,
  frameCount: number,
  faces: number
): string => {
  const keyTimes = buildUniformKeyTimes(frameCount);
  if (!config.globalRotationEnabled) {
    return '\n      <g data-shape="polyhedron">\n        <use href="#ascii-face" xlink:href="#ascii-face" />\n      </g>';
  }

  let output = '\n      <g data-shape="polyhedron">';
  for (let faceIndex = 0; faceIndex < faces; faceIndex += 1) {
    const series = buildPanelFaceSeries(config, width, height, faceIndex, faces, frameCount);
    const transformComponents = buildTransformComponentSeries(series.matrixValues);
    const firstOpacity = firstSeriesValue(series.opacityValues, toFixed(FACE_FAR_OPACITY, 3));
    output += `
        <g opacity="${firstOpacity}">
          <animate attributeName="opacity" dur="${duration}" repeatCount="${repeat}" values="${series.opacityValues}" keyTimes="${keyTimes}" calcMode="linear" fill="freeze" />
          <g transform="translate(${transformComponents.firstTranslate})">
            <animateTransform attributeName="transform" type="translate" dur="${duration}" repeatCount="${repeat}" values="${transformComponents.translateValues}" keyTimes="${keyTimes}" calcMode="linear" fill="freeze" />
            <g transform="rotate(${transformComponents.firstRotate})">
              <animateTransform attributeName="transform" type="rotate" dur="${duration}" repeatCount="${repeat}" values="${transformComponents.rotateValues}" keyTimes="${keyTimes}" calcMode="linear" fill="freeze" />
              <g transform="scale(${transformComponents.firstScale})">
                <animateTransform attributeName="transform" type="scale" dur="${duration}" repeatCount="${repeat}" values="${transformComponents.scaleValues}" keyTimes="${keyTimes}" calcMode="linear" fill="freeze" />
                <g transform="skewX(${transformComponents.firstSkew})">
                  <animateTransform attributeName="transform" type="skewX" dur="${duration}" repeatCount="${repeat}" values="${transformComponents.skewValues}" keyTimes="${keyTimes}" calcMode="linear" fill="freeze" />
                  <use href="#ascii-face" xlink:href="#ascii-face" />
                </g>
              </g>
            </g>
          </g>
        </g>`;
  }
  output += '\n      </g>';
  return output;
};

const buildShapeFaceSample = (
  config: PortraitConfig,
  width: number,
  height: number,
  faceWidth: number,
  faceHeight: number,
  shape: ShapeDefinition,
  faceIndex: number,
  phase: number
): { matrix: string; depth: number; opacity: number } => {
  const speedX = config.globalRotationSpeedX ?? 0;
  const speedY = config.globalRotationSpeedY ?? 1;
  const speedZ = config.globalRotationSpeedZ ?? 0;
  const ax = TWO_PI * speedX * phase;
  const ay = TWO_PI * speedY * phase;
  const az = TWO_PI * speedZ * phase;
  const rot = buildEulerMatrix(ax, ay, az);
  const face = shape.faces[faceIndex];

  // Normalize shape so its max vertex distance matches cube convention
  const maxDist = Math.max(...shape.vertices.map(vtx => Math.hypot(vtx.x, vtx.y, vtx.z)));
  const normalizedRadius = CUBE_RADIUS / (maxDist || 1);

  const rotatedNormal = rotateVec(rot, face.normal);
  const rotatedCenter = scaleVec(rotateVec(rot, face.center), normalizedRadius);

  const lift = clamp(config.perspective, 0.2, 3);
  const cameraZ = CAMERA_BASE + (1.1 - lift) * 0.5;
  const focal = Math.min(width, height) * FOCAL_SCALE;
  const cx = width / 2;
  const cy = height / 2;

  // Compute 4 bounding-quad corners from face basis vectors
  const fRadius = face.radius;
  const c0 = addVec(addVec(face.center, scaleVec(face.u, -fRadius)), scaleVec(face.v, -fRadius));
  const c1 = addVec(addVec(face.center, scaleVec(face.u, fRadius)), scaleVec(face.v, -fRadius));
  const c2 = addVec(addVec(face.center, scaleVec(face.u, fRadius)), scaleVec(face.v, fRadius));
  const c3 = addVec(addVec(face.center, scaleVec(face.u, -fRadius)), scaleVec(face.v, fRadius));

  // Rotate and scale to world space
  const w0 = scaleVec(rotateVec(rot, c0), normalizedRadius);
  const w1 = scaleVec(rotateVec(rot, c1), normalizedRadius);
  const w2 = scaleVec(rotateVec(rot, c2), normalizedRadius);
  const w3 = scaleVec(rotateVec(rot, c3), normalizedRadius);

  // Project to screen
  const p0 = projectPoint(w0, cx, cy, focal, cameraZ);
  const p1 = projectPoint(w1, cx, cy, focal, cameraZ);
  const p2 = projectPoint(w2, cx, cy, focal, cameraZ);
  const p3 = projectPoint(w3, cx, cy, focal, cameraZ);

  // 4-corner least-squares affine (matches cube approach)
  const fW = Math.max(1, faceWidth);
  const fH = Math.max(1, faceHeight);
  const a = ((p1.x + p2.x) - (p0.x + p3.x)) / (2 * fW);
  const b = ((p1.y + p2.y) - (p0.y + p3.y)) / (2 * fW);
  const c_val = ((p2.x + p3.x) - (p0.x + p1.x)) / (2 * fH);
  const d = ((p2.y + p3.y) - (p0.y + p1.y)) / (2 * fH);
  const e = (p0.x + p1.x + p2.x + p3.x) / 4;
  const f = (p0.y + p1.y + p2.y + p3.y) / 4;

  const cutoff = -0.1;
  const visibleFactor = clamp((rotatedNormal.z - cutoff) / (1 - cutoff), 0, 1);
  const depthNorm = clamp((rotatedCenter.z + normalizedRadius) / (2 * normalizedRadius), 0, 1);
  const opacity = clamp(
    FACE_FAR_OPACITY + visibleFactor * 0.68 + depthNorm * 0.05,
    FACE_FAR_OPACITY,
    FACE_NEAR_OPACITY
  );

  return {
    matrix: `${toFixed(a, 4)} ${toFixed(b, 4)} ${toFixed(c_val, 4)} ${toFixed(d, 4)} ${toFixed(e, 2)} ${toFixed(f, 2)}`,
    depth: rotatedCenter.z,
    opacity
  };
};

const buildShapeWireframePathFromAngles = (
  config: PortraitConfig,
  width: number,
  height: number,
  shape: ShapeDefinition,
  ax: number,
  ay: number,
  az: number
): string => {
  const rot = buildEulerMatrix(ax, ay, az);
  const lift = clamp(config.perspective, 0.2, 3);
  const cameraZ = CAMERA_BASE + (1.1 - lift) * 0.5;
  const focal = Math.min(width, height) * FOCAL_SCALE;
  const maxDist = Math.max(...shape.vertices.map(vtx => Math.hypot(vtx.x, vtx.y, vtx.z)));
  const normalizedRadius = CUBE_RADIUS / (maxDist || 1);

  const projected = shape.vertices.map((vertex) =>
    projectPoint(scaleVec(rotateVec(rot, vertex), normalizedRadius), width / 2, height / 2, focal, cameraZ)
  );

  const commands: string[] = [];
  for (const [from, to] of shape.edges) {
    const p1 = projected[from];
    const p2 = projected[to];
    commands.push(`M ${toFixed(p1.x, 3)} ${toFixed(p1.y, 3)} L ${toFixed(p2.x, 3)} ${toFixed(p2.y, 3)}`);
  }
  return commands.join(' ');
};

const renderShape = (
  config: PortraitConfig,
  width: number,
  height: number,
  duration: string,
  repeat: string,
  frameCount: number,
  faceWidth: number,
  faceHeight: number,
  shape: ShapeDefinition
): string => {
  const keyTimes = buildUniformKeyTimes(frameCount);
  const faceCount = shape.faces.length;

  if (!config.globalRotationEnabled) {
    return `\n      <g data-shape="${shape.type}">\n        <use href="#ascii-face" xlink:href="#ascii-face" />\n      </g>`;
  }

  let output = `\n      <g data-shape="${shape.type}" data-face-count="${faceCount}">`;
  for (let faceIndex = 0; faceIndex < faceCount; faceIndex += 1) {
    const matrixValues: string[] = [];
    const opacityValues: string[] = [];

    for (let idx = 0; idx <= frameCount; idx += 1) {
      const phase = idx === frameCount ? 0 : idx / frameCount;
      const sample = buildShapeFaceSample(config, width, height, faceWidth, faceHeight, shape, faceIndex, phase);
      matrixValues.push(sample.matrix);
      opacityValues.push(toFixed(sample.opacity, 3));
    }

    const transformComponents = buildTransformComponentSeries(matrixValues.join(';'));
    const firstOpacity = firstSeriesValue(opacityValues.join(';'), toFixed(FACE_FAR_OPACITY, 3));
    output += `
        <g data-shape-face="${faceIndex}" opacity="${firstOpacity}">
          <animate attributeName="opacity" dur="${duration}" repeatCount="${repeat}" values="${opacityValues.join(';')}" keyTimes="${keyTimes}" calcMode="linear" fill="freeze" />
          <g transform="translate(${transformComponents.firstTranslate})">
            <animateTransform attributeName="transform" type="translate" dur="${duration}" repeatCount="${repeat}" values="${transformComponents.translateValues}" keyTimes="${keyTimes}" calcMode="linear" fill="freeze" />
            <g transform="rotate(${transformComponents.firstRotate})">
              <animateTransform attributeName="transform" type="rotate" dur="${duration}" repeatCount="${repeat}" values="${transformComponents.rotateValues}" keyTimes="${keyTimes}" calcMode="linear" fill="freeze" />
              <g transform="scale(${transformComponents.firstScale})">
                <animateTransform attributeName="transform" type="scale" dur="${duration}" repeatCount="${repeat}" values="${transformComponents.scaleValues}" keyTimes="${keyTimes}" calcMode="linear" fill="freeze" />
                <g transform="skewX(${transformComponents.firstSkew})">
                  <animateTransform attributeName="transform" type="skewX" dur="${duration}" repeatCount="${repeat}" values="${transformComponents.skewValues}" keyTimes="${keyTimes}" calcMode="linear" fill="freeze" />
                  <use href="#ascii-face" xlink:href="#ascii-face" />
                  <rect x="${toFixed(-faceWidth / 2, 2)}" y="${toFixed(-faceHeight / 2, 2)}" width="${toFixed(faceWidth, 2)}" height="${toFixed(faceHeight, 2)}" fill="none" stroke="#fff" stroke-opacity="${toFixed(FACE_WIREFRAME_STROKE_OPACITY, 3)}" stroke-width="${toFixed(FACE_WIREFRAME_STROKE_WIDTH, 2)}" />
                </g>
              </g>
            </g>
          </g>
        </g>`;
  }

  // Wireframe edges
  const speedX = config.globalRotationSpeedX ?? 0;
  const speedY = config.globalRotationSpeedY ?? 0;
  const speedZ = config.globalRotationSpeedZ ?? 0;
  const wireframeValues: string[] = [];
  for (let idx = 0; idx <= frameCount; idx += 1) {
    const phase = idx === frameCount ? 0 : idx / frameCount;
    const ax = TWO_PI * speedX * phase;
    const ay = TWO_PI * speedY * phase;
    const az = TWO_PI * speedZ * phase;
    wireframeValues.push(buildShapeWireframePathFromAngles(config, width, height, shape, ax, ay, az));
  }
  const firstWireframe = wireframeValues[0] ?? '';
  output += `
        <path data-shape-wireframe="animated" d="${firstWireframe}" fill="none" stroke="#fff" stroke-opacity="${toFixed(FACE_WIREFRAME_STROKE_OPACITY, 3)}" stroke-width="${toFixed(FACE_WIREFRAME_STROKE_WIDTH, 2)}">
          <animate attributeName="d" dur="${duration}" repeatCount="${repeat}" values="${wireframeValues.join(';')}" keyTimes="${keyTimes}" calcMode="linear" fill="freeze" />
        </path>`;
  output += '\n      </g>';
  return output;
};

export function toSvg(layers: PoseLayers, config: PortraitConfig): { svg: string; checks: VerificationCheck[] } {
  const width = config.width;
  const height = config.height;
  const layout = computeGridLayout(layers, config);
  const faces = clampFaces(config);
  const frameCount = clampFrameCount(config, faces);
  const duration = `${config.globalRotationDurationSec ?? config.durationSec}s`;
  const repeat = getLoopValue(config.loop);

  const faceWidth = layout.cellWidth * Math.max(1, layers.cols);
  const faceHeight = layout.rowStep * Math.max(1, layers.rows);
  const faceContent = renderAsciiFaceContent(layers, layout);

  const shapeType = config.shapeType;
  let facesContent: string;
  let expectedFaceCount = faces;
  if (shapeType && shapeType !== 'cube') {
    const shape = getShapeDefinition(shapeType);
    expectedFaceCount = shape.faces.length;
    facesContent = renderShape(config, width, height, duration, repeat, frameCount, faceWidth, faceHeight, shape);
  } else if (faces === 6) {
    expectedFaceCount = 6;
    facesContent = renderCube(config, width, height, duration, repeat, frameCount, faceWidth, faceHeight);
  } else {
    facesContent = renderPolyhedron(config, width, height, duration, repeat, frameCount, faces);
  }

  const aspectTransform = layout.aspectCorrection !== 1 && config.aspectPreserveMode === 'source'
    ? ` transform="scale(${toFixed(layout.aspectCorrection, 3)} 1)"`
    : '';

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" text-rendering="optimizeSpeed" shape-rendering="crispEdges">`,
    `  <rect width="100%" height="100%" fill="#000" />`,
    `  <g font-family="monospace" fill="#fff" font-size="${toFixed(layout.fontSize, 2)}" text-anchor="start">`,
    `    <defs>`,
    `      <g id="ascii-face"${aspectTransform}>${faceContent}`,
    `      </g>`,
    `    </defs>${facesContent}`,
    `  </g>`,
    `</svg>`
  ].join('\n');

  // Self-verification checks
  const checks: VerificationCheck[] = [];
  const faceMarkerCount = (svg.match(/data-cube-face="|data-shape-face="/g) ?? []).length;
  const hasDefs = svg.includes('<defs>');
  const hasShapeGroup = svg.includes('data-shape="');
  checks.push({
    check: 'face-count',
    passed: faceMarkerCount >= expectedFaceCount,
    detail: `expected=${expectedFaceCount} actual=${faceMarkerCount}`
  });
  checks.push({
    check: 'svg-defs',
    passed: hasDefs,
    detail: hasDefs ? 'defs present' : 'defs missing'
  });
  checks.push({
    check: 'shape-group',
    passed: hasShapeGroup,
    detail: hasShapeGroup ? 'shape group present' : 'shape group missing'
  });

  return { svg, checks };
}
