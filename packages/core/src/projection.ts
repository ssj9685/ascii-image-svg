import { Axis, Direction, ProjectionSample } from './types';

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));
const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

export function getProjectedRowTransform(
  depth: number,
  angleDeg: number,
  axis: Axis,
  direction: Direction,
  perspective: number
): ProjectionSample {
  const d = clamp01(depth);
  const depthCurve = d * d;
  const dir = direction === 'cw' ? 1 : -1;
  const theta = (angleDeg * dir * Math.PI) / 180;
  const sin = Math.sin(theta);
  const cos = Math.cos(theta);
  const lift = clamp(perspective, 0.2, 3);
  const depthScale = clamp(0.2 + 0.8 * d, 0.2, 1);
  const depthWarp = clamp(0.58 * depthScale + 0.42 * depthCurve, 0.2, 1);
  const baseTx = clamp(sin * 10 * lift * depthWarp, -15, 15);
  const baseTy = clamp((1 - cos) * 6 * lift * depthWarp, -12, 12);
  const stretch = 0.032 * depthScale;

  switch (axis) {
    case 'x':
      return {
        depth: d,
        tx: 0,
        ty: baseTy,
        sx: 1 + (cos - 1) * stretch,
        sy: clamp(1 + sin * stretch * 1.05, 0.91, 1.06)
      };
    case 'y':
      return {
        depth: d,
        tx: baseTx,
        ty: 0,
        sx: clamp(1 + sin * stretch * 1.05, 0.91, 1.06),
        sy: 1 + (cos - 1) * stretch
      };
    case 'xy':
      return {
        depth: d,
        tx: baseTx * (0.92 + 0.08 * depthCurve),
        ty: baseTy * (0.92 + 0.06 * (1 - depthCurve)),
        sx: 1 + sin * stretch,
        sy: 1 + sin * stretch * 0.35
      };
    case 'yx':
      return {
        depth: d,
        tx: baseTx * (0.85 + 0.15 * depthCurve),
        ty: baseTy * (1.02 + 0.12 * (1 - depthCurve)),
        sx: 1 + (cos - 1) * stretch * 0.6,
        sy: 1 + sin * stretch * 0.6
      };
    case 'z':
    default:
      return {
        depth: d,
        tx: 0,
        ty: 0,
        sx: 1,
        sy: 1
      };
  }
}
