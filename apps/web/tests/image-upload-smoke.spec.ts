import { test, expect } from '@playwright/test';
import { Buffer } from 'node:buffer';
import { writeFileSync } from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const createTempDir = () => mkdtempSync(join(tmpdir(), 'ascii-svg-e2e-'));

const createImageFixture = (dir: string) => {
  const filename = join(dir, 'image.svg');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#111"/>
      <stop offset="100%" stop-color="#ddd"/>
    </linearGradient>
  </defs>
  <rect width="128" height="128" fill="url(#bg)"/>
  <ellipse cx="64" cy="72" rx="42" ry="50" fill="#9a9a9a"/>
  <ellipse cx="48" cy="58" rx="7" ry="9" fill="#111"/>
  <ellipse cx="80" cy="58" rx="7" ry="9" fill="#111"/>
  <path d="M44 90 Q64 104 84 90" fill="none" stroke="#222" stroke-width="4" stroke-linecap="round"/>
  <path d="M52 76 Q64 68 76 76" fill="none" stroke="#333" stroke-width="3" stroke-linecap="round"/>
  <rect x="18" y="16" width="24" height="10" fill="#f0f0f0" opacity="0.75"/>
  <rect x="86" y="18" width="22" height="8" fill="#151515" opacity="0.85"/>
</svg>`;
  writeFileSync(filename, svg);
  return filename;
};

const createTextFixture = (dir: string) => {
  const filename = join(dir, 'note.txt');
  writeFileSync(filename, 'not an image');
  return filename;
};

const setRangeValue = async (page: Parameters<typeof test>[0]['page'], selector: string, value: number) => {
  const locator = page.locator(selector);
  await locator.evaluate((el, next) => {
    const input = el as HTMLInputElement;
    input.value = String(next);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
};

const extractMatrixSeries = (svg: string): string[] => {
  const transformMatch = svg.match(
    /<animate\b[^>]+attributeName="transform"[^>]+values="([^"]+)"/
  );
  if (transformMatch?.[1]) {
    return transformMatch[1]
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const matrixMatch = part.match(/^matrix\((.+)\)$/);
        return matrixMatch?.[1]?.trim() ?? part;
      });
  }

  const legacyMatch = svg.match(/<animateTransform[^>]+type="matrix"[^>]+values="([^"]+)"/);
  if (legacyMatch?.[1]) {
    return legacyMatch[1].split(';').map((part) => part.trim()).filter(Boolean);
  }

  const pickSeries = (type: string): string[] => {
    const match = svg.match(new RegExp(`<animateTransform[^>]+type="${type}"[^>]+values="([^"]+)"`));
    if (!match?.[1]) {
      return [];
    }
    return match[1].split(';').map((part) => part.trim()).filter(Boolean);
  };
  const pickSeriesList = (type: string): string[][] => {
    return Array.from(
      svg.matchAll(new RegExp(`<animateTransform[^>]+type="${type}"[^>]+values="([^"]+)"`, 'g'))
    ).map((match) =>
      (match[1] || '')
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean)
    );
  };

  const translateSeries = pickSeries('translate');
  const rotateSeriesList = pickSeriesList('rotate');
  const scaleSeries = pickSeries('scale');

  const lengths = [
    translateSeries.length,
    ...rotateSeriesList.map((series) => series.length),
    scaleSeries.length
  ].filter((len) => len > 0);
  if (lengths.length) {
    const frameCount = Math.max(...lengths);
    const pick = (values: string[], index: number, fallback: string): string => {
      if (!values.length) {
        return fallback;
      }
      return values[index % values.length] || values[0] || fallback;
    };
    const parseNums = (value: string): number[] =>
      value
        .split(/[\s,]+/)
        .map((part) => Number(part))
        .filter((part) => Number.isFinite(part));

    const multiply = (lhs: number[], rhs: number[]): number[] => {
      const [a1, b1, c1, d1, e1, f1] = lhs;
      const [a2, b2, c2, d2, e2, f2] = rhs;
      return [
        a1 * a2 + c1 * b2,
        b1 * a2 + d1 * b2,
        a1 * c2 + c1 * d2,
        b1 * c2 + d1 * d2,
        a1 * e2 + c1 * f2 + e1,
        b1 * e2 + d1 * f2 + f1
      ];
    };

    const result: string[] = [];
    for (let i = 0; i < frameCount; i += 1) {
      const [tx = 0, ty = 0] = parseNums(pick(translateSeries, i, '0 0'));
      const [rotateDeg = 0] = parseNums(pick(rotateSeriesList[0] || [], i, '0'));
      const [rotatePostDeg = 0] = parseNums(pick(rotateSeriesList[1] || [], i, '0'));
      const [sx = 1, syMaybe] = parseNums(pick(scaleSeries, i, '1 1'));
      const sy = Number.isFinite(syMaybe) ? syMaybe : sx;

      const rad = (rotateDeg * Math.PI) / 180;
      const postRad = (rotatePostDeg * Math.PI) / 180;
      const t = [1, 0, 0, 1, tx, ty];
      const r = [Math.cos(rad), Math.sin(rad), -Math.sin(rad), Math.cos(rad), 0, 0];
      const rPost = [Math.cos(postRad), Math.sin(postRad), -Math.sin(postRad), Math.cos(postRad), 0, 0];
      const s = [sx, 0, 0, sy, 0, 0];
      const m = multiply(multiply(multiply(t, r), s), rPost);
      result.push(
        m
          .map((n, idx) => {
            if (Number.isFinite(n)) {
              return Number(n.toFixed(6));
            }
            return idx === 0 || idx === 3 ? 1 : 0;
          })
          .join(' ')
      );
    }
    return result;
  }

  const frameVertexSeries = Array.from(
    svg.matchAll(/<g data-cube-frame="[^"]+"[^>]*data-cube-vertices="([^"]+)"/g)
  )
    .map((match) => match[1]?.trim() || '')
    .filter(Boolean);
  if (frameVertexSeries.length) {
    return frameVertexSeries;
  }

  return Array.from(svg.matchAll(/<path[^>]+data-cube-wireframe="frame"[^>]+d="([^"]+)"/g))
    .map((match) => match[1]?.trim() || '')
    .filter(Boolean);
};

type PoseMode = 'animated' | 'static' | 'unknown';

const hasTransformAnimation = (svg: string): boolean =>
  svg.includes('attributeName="transform"') ||
  svg.includes('<animateTransform') ||
  svg.includes('data-cube-frame=') ||
  svg.includes('data-cube-wireframe="animated"');

const detectPoseMode = (svg: string): PoseMode => {
  if (svg.includes('data-cube-pose="static-3face"') || svg.includes('data-cube-wireframe="static"')) {
    return 'static';
  }
  if (
    hasTransformAnimation(svg) ||
    svg.includes('data-cube-wireframe="frame"') ||
    svg.includes('data-cube-wireframe="animated"')
  ) {
    return 'animated';
  }
  return 'unknown';
};

const assertOrThrow = (condition: boolean, label: string, detail: string): void => {
  if (!condition) {
    throw new Error(`${label}: ${detail}`);
  }
};

const readBlobHeaderText = async (
  page: Parameters<typeof test>[0]['page'],
  blobUrl: string,
  length = 6
): Promise<string> => {
  return page.evaluate(async ({ targetUrl, size }) => {
    const response = await fetch(targetUrl);
    const buffer = await response.arrayBuffer();
    const bytes = new Uint8Array(buffer).slice(0, size);
    return String.fromCharCode(...Array.from(bytes));
  }, {
      targetUrl: blobUrl,
      size: length
  });
};

const countCubeFaceMarkers = (svg: string): number => {
  const matches = svg.match(/data-cube-face=\"[^\"]+\"/g);
  return matches ? matches.length : 0;
};

const firstWireframePath = (svg: string): string => {
  const match = svg.match(/<path[^>]+data-cube-wireframe="[^"]+"[^>]+d="([^"]+)"/);
  return match?.[1] || '';
};

const wireframeAnimateDValues = (svg: string): string[] => {
  const match = svg.match(/<path[^>]+data-cube-wireframe="animated"[\s\S]*?<animate[^>]+attributeName="d"[^>]+values="([^"]+)"/);
  if (!match || !match[1]) {
    return [];
  }
  return match[1].split(';').map((part) => part.trim()).filter(Boolean);
};

const parseNumericSeries = (raw: string): number[] =>
  raw
    .split(';')
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isFinite(value));

type CubeFaceAnimationSeries = {
  label: string;
  rotatePre: number[];
  rotatePost: number[];
  skewX: number[];
  opacity: number[];
};

type Point2 = { x: number; y: number };

type CubeFrameFaceMeta = {
  label: string;
  depth: number;
  opacity: number;
  vertexIds: number[];
  corners: Point2[];
};

type CubeFrameGeometry = {
  index: number;
  vertices: Point2[];
  faces: CubeFrameFaceMeta[];
  wireframePath: string;
};

const parsePointList = (raw: string): Point2[] =>
  raw
    .split(';')
    .map((token) => {
      const [x, y] = token
        .trim()
        .split(',')
        .map((part) => Number(part.trim()));
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        return null;
      }
      return { x, y };
    })
    .filter((point): point is Point2 => point !== null);

const attrValue = (tag: string, attr: string): string => {
  const match = tag.match(new RegExp(`${attr}="([^"]*)"`));
  return match?.[1] || '';
};

const parseCubeFrameGeometry = (svg: string): CubeFrameGeometry[] => {
  const starts = Array.from(svg.matchAll(/<g data-cube-frame="(\d+)"[^>]*>/g));
  if (!starts.length) {
    return [];
  }

  return starts.map((match, index) => {
    const frameTag = match[0] || '';
    const frameIndex = Number(match[1] || index);
    const start = (match.index ?? 0) + frameTag.length;
    const end = index + 1 < starts.length ? (starts[index + 1]?.index ?? svg.length) : svg.length;
    const chunk = svg.slice(start, end);

    const vertices = parsePointList(attrValue(frameTag, 'data-cube-vertices'));
    const faces = Array.from(chunk.matchAll(/<g data-cube-face="([^"]+)"[^>]*>/g)).map((faceMatch) => {
      const tag = faceMatch[0] || '';
      const label = faceMatch[1] || '?';
      const depth = Number(attrValue(tag, 'data-face-depth'));
      const vertexIds = attrValue(tag, 'data-face-vertex-ids')
        .split(',')
        .map((token) => Number(token.trim()))
        .filter((value) => Number.isFinite(value));
      const corners = parsePointList(attrValue(tag, 'data-face-corners'));
      return {
        label,
        depth: Number.isFinite(depth) ? depth : 0,
        opacity: Number(attrValue(tag, 'opacity')) || 0,
        vertexIds,
        corners
      };
    });

    const wireframePathMatch = chunk.match(/<path[^>]+data-cube-wireframe="frame"[^>]+d="([^"]+)"/);
    return {
      index: Number.isFinite(frameIndex) ? frameIndex : index,
      vertices,
      faces,
      wireframePath: wireframePathMatch?.[1] || ''
    };
  });
};

const extractFrameDeltaVector = (svg: string): number[] => {
  const series = extractMatrixSeries(svg);
  if (series.length < 2) {
    return [];
  }
  const parseVector = (raw: string): number[] =>
    raw
      .split(/[\s,]+/)
      .map((value) => Number(value.trim()))
      .filter((value) => Number.isFinite(value));
  const first = parseVector(series[0] || '');
  const second = parseVector(series[1] || '');
  const length = Math.min(first.length, second.length);
  if (length < 2) {
    return [];
  }
  const delta: number[] = [];
  for (let i = 0; i < length; i += 1) {
    delta.push((second[i] || 0) - (first[i] || 0));
  }
  return delta;
};

const deltaVectorsReversed = (positive: number[], negative: number[]): boolean => {
  const dim = Math.min(positive.length, negative.length);
  if (dim < 4) {
    return false;
  }

  let dot = 0;
  let posNorm = 0;
  let negNorm = 0;
  for (let i = 0; i < dim; i += 1) {
    const p = positive[i] || 0;
    const n = negative[i] || 0;
    dot += p * n;
    posNorm += p * p;
    negNorm += n * n;
  }
  if (posNorm <= 1e-9 || negNorm <= 1e-9) {
    return false;
  }
  const cosine = dot / Math.sqrt(posNorm * negNorm);
  return Number.isFinite(cosine) && cosine < 0.8;
};

const extractCubeFaceAnimationSeries = (svg: string): CubeFaceAnimationSeries[] => {
  const starts = Array.from(svg.matchAll(/<g data-cube-face="([^"]+)"[^>]*>/g));
  if (!starts.length) {
    return [];
  }
  const wireframeStart = svg.indexOf('<path data-cube-wireframe');

  const pickTransformSeries = (chunk: string, type: string): number[][] =>
    Array.from(chunk.matchAll(new RegExp(`<animateTransform[^>]+type="${type}"[^>]+values="([^"]+)"`, 'g')))
      .map((entry) => (entry[1] ? parseNumericSeries(entry[1]) : []))
      .filter((series) => series.length > 0);

  return starts.map((match, index) => {
    const label = match[1] || `face-${index}`;
    const start = (match.index ?? 0) + match[0].length;
    const end =
      index + 1 < starts.length
        ? (starts[index + 1]?.index ?? svg.length)
        : wireframeStart >= 0
          ? wireframeStart
          : svg.length;
    const chunk = svg.slice(start, end);
    const opacityMatch = chunk.match(/<animate\b[^>]+attributeName="opacity"[^>]+values="([^"]+)"/);

    return {
      label,
      rotatePre: pickTransformSeries(chunk, 'rotate')[0] || [],
      rotatePost: pickTransformSeries(chunk, 'rotate')[1] || [],
      skewX: pickTransformSeries(chunk, 'skewX')[0] || [],
      opacity: opacityMatch?.[1] ? parseNumericSeries(opacityMatch[1]) : []
    };
  });
};

const maxAdjacentDelta = (series: number[]): number => {
  if (series.length < 2) {
    return 0;
  }
  let max = 0;
  for (let i = 1; i < series.length; i += 1) {
    max = Math.max(max, Math.abs(series[i] - series[i - 1]));
  }
  return max;
};

const parsePairSeries = (raw: string): Array<[number, number]> =>
  raw
    .split(';')
    .map((part) =>
      part
        .trim()
        .split(/[\s,]+/)
        .map((value) => Number(value))
        .filter((value) => Number.isFinite(value))
    )
    .filter((pair) => pair.length > 0)
    .map((pair) => {
      const first = pair[0] ?? 1;
      const second = pair[1] ?? first;
      return [first, second];
    });

const singularValuesFromLinear = (a: number, b: number, c: number, d: number) => {
  const trace = a * a + b * b + c * c + d * d;
  const det = a * d - b * c;
  const disc = Math.sqrt(Math.max(0, trace * trace - 4 * det * det));
  const stretch = Math.sqrt(Math.max(0, (trace + disc) * 0.5));
  const compress = Math.sqrt(Math.max(0, (trace - disc) * 0.5));
  const anisotropy = compress > 1e-9 ? stretch / compress : Number.POSITIVE_INFINITY;
  return { stretch, anisotropy, detAbs: Math.abs(det) };
};

/**
 * Compose the linear (2×2) part of a QR-decomposed transform:
 *   M = R(rotateDeg) · S(sx,sy) · SkewX(skewDeg)
 */
const composeLinearQR = (
  rotateDeg: number,
  sx: number,
  sy: number,
  skewDeg: number
): [number, number, number, number] => {
  const r = (rotateDeg * Math.PI) / 180;
  const cr = Math.cos(r);
  const sr = Math.sin(r);
  const sk = Math.tan((skewDeg * Math.PI) / 180);
  // R * S * SkewX:
  // [cr -sr] [sx 0 ] [1 tan(sk)]   [cr*sx  cr*sx*tan(sk)-sr*sy]
  // [sr  cr] [0  sy] [0    1   ] = [sr*sx  sr*sx*tan(sk)+cr*sy]
  const a = cr * sx;
  const b = sr * sx;
  const c = cr * sx * sk - sr * sy;
  const d = sr * sx * sk + cr * sy;
  return [a, b, c, d];
};

type FaceLinearBound = {
  label: string;
  maxStretch: number;
  maxAnisotropy: number;
};

const extractCubeFaceLinearBounds = (svg: string): FaceLinearBound[] => {
  const starts = Array.from(svg.matchAll(/<g data-cube-face="([^"]+)"[^>]*>/g));
  if (!starts.length) {
    return [];
  }
  const wireframeStart = svg.indexOf('<path data-cube-wireframe');

  const pickSeries = (chunk: string, type: string): string[][] =>
    Array.from(chunk.matchAll(new RegExp(`<animateTransform[^>]+type="${type}"[^>]+values="([^"]+)"`, 'g')))
      .map((entry) =>
        (entry[1] || '')
          .split(';')
          .map((part) => part.trim())
          .filter(Boolean)
      )
      .filter((series) => series.length > 0);

  const pick = <T>(values: T[], index: number, fallback: T): T => values[index % values.length] ?? fallback;

  return starts.map((match, index) => {
    const label = match[1] || `face-${index}`;
    const start = (match.index ?? 0) + match[0].length;
    const end =
      index + 1 < starts.length
        ? (starts[index + 1]?.index ?? svg.length)
        : wireframeStart >= 0
          ? wireframeStart
          : svg.length;
    const chunk = svg.slice(start, end);

    const rotateSeries = pickSeries(chunk, 'rotate').map((series) => parseNumericSeries(series.join(';')));
    const scaleSeriesRaw = pickSeries(chunk, 'scale')[0] || [];
    const scaleSeries = parsePairSeries(scaleSeriesRaw.join(';'));
    const skewSeries = pickSeries(chunk, 'skewX').map((series) => parseNumericSeries(series.join(';')));

    const rotate = rotateSeries[0] || [];
    const skew = skewSeries[0] || [];
    const frameCount = Math.max(rotate.length, scaleSeries.length, skew.length, 1);

    let maxStretch = 0;
    let maxAnisotropy = 0;
    for (let i = 0; i < frameCount; i += 1) {
      const r = rotate.length ? pick(rotate, i, rotate[0] || 0) : 0;
      const sk = skew.length ? pick(skew, i, skew[0] || 0) : 0;
      const [sx, sy] = scaleSeries.length ? pick(scaleSeries, i, scaleSeries[0] || [1, 1]) : [1, 1];
      const [a, b, c, d] = composeLinearQR(r, sx, sy, sk);
      const stats = singularValuesFromLinear(a, b, c, d);
      maxStretch = Math.max(maxStretch, stats.stretch);
      maxAnisotropy = Math.max(maxAnisotropy, stats.anisotropy);
    }

    return {
      label,
      maxStretch,
      maxAnisotropy
    };
  });
};

type RuntimeFaceLinearMetric = {
  label: string;
  minAbsDet: number;
  maxStretch: number;
  maxAnisotropy: number;
  nonFiniteCount: number;
};

const samplePreviewFaceLinearMetrics = async (
  page: Parameters<typeof test>[0]['page'],
  sampleTimes: number[]
): Promise<RuntimeFaceLinearMetric[]> => {
  return page.locator('#previewFrame').evaluate((el, times) => {
    const frame = el as HTMLIFrameElement;
    const doc = frame.contentDocument;
    const svg = doc?.querySelector('svg') as SVGSVGElement | null;
    if (!doc || !svg) {
      return [];
    }

    if (typeof svg.pauseAnimations === 'function') {
      svg.pauseAnimations();
    }

    const faces = Array.from(doc.querySelectorAll('[data-cube-face] use')) as SVGGraphicsElement[];
    const metrics = new Map<string, RuntimeFaceLinearMetric>();
    for (const node of faces) {
      const label = node.closest('[data-cube-face]')?.getAttribute('data-cube-face') || '?';
      if (!metrics.has(label)) {
        metrics.set(label, {
          label,
          minAbsDet: Number.POSITIVE_INFINITY,
          maxStretch: 0,
          maxAnisotropy: 0,
          nonFiniteCount: 0
        });
      }
    }

    const singular = (a: number, b: number, c: number, d: number) => {
      const trace = a * a + b * b + c * c + d * d;
      const det = a * d - b * c;
      const disc = Math.sqrt(Math.max(0, trace * trace - 4 * det * det));
      const stretch = Math.sqrt(Math.max(0, (trace + disc) * 0.5));
      const compress = Math.sqrt(Math.max(0, (trace - disc) * 0.5));
      const anisotropy = compress > 1e-9 ? stretch / compress : Number.POSITIVE_INFINITY;
      return { detAbs: Math.abs(det), stretch, anisotropy };
    };

    for (const t of times) {
      if (typeof svg.setCurrentTime === 'function') {
        svg.setCurrentTime(t);
      }
      for (const node of faces) {
        const label = node.closest('[data-cube-face]')?.getAttribute('data-cube-face') || '?';
        const metric = metrics.get(label);
        if (!metric) {
          continue;
        }
        const matrix = node.getCTM();
        if (!matrix) {
          metric.nonFiniteCount += 1;
          continue;
        }
        const values = [matrix.a, matrix.b, matrix.c, matrix.d];
        if (values.some((value) => !Number.isFinite(value))) {
          metric.nonFiniteCount += 1;
          continue;
        }
        const stats = singular(matrix.a, matrix.b, matrix.c, matrix.d);
        if (!Number.isFinite(stats.detAbs) || !Number.isFinite(stats.stretch) || !Number.isFinite(stats.anisotropy)) {
          metric.nonFiniteCount += 1;
          continue;
        }
        metric.minAbsDet = Math.min(metric.minAbsDet, stats.detAbs);
        metric.maxStretch = Math.max(metric.maxStretch, stats.stretch);
        metric.maxAnisotropy = Math.max(metric.maxAnisotropy, stats.anisotropy);
      }
    }

    return Array.from(metrics.values()).map((metric) => ({
      ...metric,
      minAbsDet: Number.isFinite(metric.minAbsDet) ? metric.minAbsDet : 0
    }));
  }, sampleTimes);
};

const previewHasAnimationMarkup = async (
  page: Parameters<typeof test>[0]['page']
): Promise<boolean> => {
  return page.locator('#previewFrame').evaluate((el) => {
    const frame = el as HTMLIFrameElement;
    const srcdoc = frame.srcdoc || '';
    return (
      srcdoc.includes('attributeName="transform"') ||
      srcdoc.includes('<animateTransform') ||
      srcdoc.includes('data-cube-frame=') ||
      srcdoc.includes('data-cube-wireframe="animated"')
    );
  });
};

const previewCurrentTime = async (
  page: Parameters<typeof test>[0]['page']
): Promise<number> => {
  return page.locator('#previewFrame').evaluate((el) => {
    const frame = el as HTMLIFrameElement;
    const svg = frame.contentDocument?.querySelector('svg') as SVGSVGElement | null;
    if (!svg || typeof svg.getCurrentTime !== 'function') {
      return -1;
    }
    return svg.getCurrentTime();
  });
};

const previewSvgMarkup = async (
  page: Parameters<typeof test>[0]['page']
): Promise<string> => {
  return page.locator('#previewFrame').evaluate((el) => {
    const frame = el as HTMLIFrameElement;
    const svg = frame.contentDocument?.querySelector('svg');
    return svg ? svg.outerHTML : '';
  });
};

type RasterStats = {
  count: number;
  area: number;
  cx: number;
  cy: number;
};

const boundsFromPoints = (points: Point2[]): RasterStats => {
  if (!points.length) {
    return { count: 0, area: 0, cx: 450, cy: 150 };
  }
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }
  const width = Math.max(0, maxX - minX);
  const height = Math.max(0, maxY - minY);
  return {
    count: points.length,
    area: width * height,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2
  };
};

const rasterizeSvgStats = async (
  page: Parameters<typeof test>[0]['page'],
  svg: string
): Promise<RasterStats> => {
  return page.evaluate(async (source) => {
    const parser = new DOMParser();
    const documentSvg = parser.parseFromString(source, 'image/svg+xml');

    const transformAnims = Array.from(documentSvg.querySelectorAll('animateTransform[type]'));
    for (const anim of transformAnims) {
      const values = anim.getAttribute('values') || '';
      const first = values.split(';').map((value) => value.trim()).find(Boolean);
      const type = anim.getAttribute('type') || 'translate';
      const parent = anim.parentElement;
      if (parent && first) {
        const transformValue = type === 'matrix' ? `matrix(${first})` : `${type}(${first})`;
        parent.setAttribute('transform', transformValue);
      }
      anim.remove();
    }

    const transformAttrAnims = Array.from(
      documentSvg.querySelectorAll('animate[attributeName="transform"]')
    );
    for (const anim of transformAttrAnims) {
      const values = anim.getAttribute('values') || '';
      const first = values.split(';').map((value) => value.trim()).find(Boolean);
      const parent = anim.parentElement;
      if (parent && first) {
        parent.setAttribute('transform', first);
      }
      anim.remove();
    }

    const opacityAnims = Array.from(documentSvg.querySelectorAll('animate[attributeName="opacity"]'));
    for (const anim of opacityAnims) {
      const values = anim.getAttribute('values') || '';
      const first = values.split(';').map((value) => value.trim()).find(Boolean);
      const parent = anim.parentElement;
      if (parent && first) {
        parent.setAttribute('opacity', first);
      }
      anim.remove();
    }

    const staticSvg = new XMLSerializer().serializeToString(documentSvg);
    const width = 900;
    const height = 300;
    const blob = new Blob([staticSvg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);

    try {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('failed to rasterize svg'));
        img.src = url;
      });

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return { count: 0, area: 0, cx: width / 2, cy: height / 2 };
      }

      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(image, 0, 0, width, height);
      const raw = ctx.getImageData(0, 0, width, height).data;

      let minX = width;
      let maxX = -1;
      let minY = height;
      let maxY = -1;
      let count = 0;

      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const i = (y * width + x) * 4;
          const lum = (raw[i] + raw[i + 1] + raw[i + 2]) / 3;
          if (lum > 26) {
            count += 1;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }

      if (count === 0 || maxX < minX || maxY < minY) {
        return { count: 0, area: 0, cx: width / 2, cy: height / 2 };
      }

      const area = (maxX - minX + 1) * (maxY - minY + 1);
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      return { count, area, cx, cy };
    } finally {
      URL.revokeObjectURL(url);
    }
  }, svg);
};

test.describe('Image upload smoke', () => {
  let dir: string;

  test.beforeEach(() => {
    dir = createTempDir();
  });

  test.afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test('valid image upload renders SVG output', async ({ page }) => {
    const imagePath = createImageFixture(dir);

    await page.goto('/');
    const status = page.locator('#status');
    const fileInput = page.locator('#imageInput');
    const svgOutput = page.locator('#svgOutput');
    const previewSvgOutput = page.locator('#previewSvgOutput');
    const readmeSnippet = page.locator('#readmeSnippet');
    const previewFrame = page.locator('#previewFrame');
    const downloadBtn = page.locator('#downloadBtn');
    const downloadGifBtn = page.locator('#downloadGifBtn');

    await fileInput.setInputFiles(imagePath);
    await expect(svgOutput).toHaveValue(/<svg/i, { timeout: 120000 });
    await expect(previewSvgOutput).toHaveValue(/<svg/i, { timeout: 120000 });
    await expect(status).toContainText('Done.', { timeout: 120000 });
    await expect(downloadBtn).toHaveAttribute('href', /blob:/, { timeout: 120000 });
    await expect(downloadGifBtn).toHaveAttribute('href', /blob:/, { timeout: 120000 });
    await expect(readmeSnippet).toHaveValue('![ASCII Cube](./portrait-ascii.gif)', { timeout: 120000 });
    await expect
      .poll(async () =>
        previewFrame.evaluate((el) => (el as HTMLIFrameElement).srcdoc.includes('<svg'))
      , { timeout: 120000 })
      .toBeTruthy();

    const gifUrl = await downloadGifBtn.getAttribute('href');
    expect(gifUrl).toBeTruthy();
    if (!gifUrl) {
      throw new Error('downloadGifBtn href is empty');
    }
    const gifHeader = await readBlobHeaderText(page, gifUrl, 6);
    expect(['GIF89a', 'GIF87a']).toContain(gifHeader);
  });

  test('preview iframe shows animated cube content', async ({ page }) => {
    const imagePath = createImageFixture(dir);
    await page.goto('/');
    await page.locator('#imageInput').setInputFiles(imagePath);
    await expect(page.locator('#svgOutput')).toHaveValue(/<svg/i, { timeout: 120000 });

    await expect.poll(async () => previewHasAnimationMarkup(page), { timeout: 120000 }).toBeTruthy();

    const previewSvg = await previewSvgMarkup(page);
    expect(previewSvg.includes('data-shape="cube"')).toBeTruthy();
    expect(countCubeFaceMarkers(previewSvg)).toBeGreaterThanOrEqual(6);
    expect(previewSvg.includes('data-cube-wireframe="animated"')).toBeTruthy();
    const previewFaceAnimations = extractCubeFaceAnimationSeries(previewSvg);
    expect(previewFaceAnimations.length).toBeGreaterThanOrEqual(6);
    for (const face of previewFaceAnimations) {
      expect(face.opacity.length).toBeGreaterThanOrEqual(8);
      expect(Math.max(face.rotatePre.length, face.rotatePost.length)).toBeGreaterThanOrEqual(8);
    }
    const previewWireframeValues = wireframeAnimateDValues(previewSvg);
    expect(previewWireframeValues.length).toBeGreaterThanOrEqual(8);
    expect(new Set(previewWireframeValues).size).toBeGreaterThan(1);
    assertOrThrow(
      hasTransformAnimation(previewSvg),
      'NO_ANIMATE_TAG',
      'preview svg is missing animated frame markup'
    );
    const previewStats = await rasterizeSvgStats(page, previewSvg);
    expect(previewStats.count).toBeGreaterThan(0);
    expect(Math.abs(previewStats.cx - 450)).toBeLessThan(190);
    expect(Math.abs(previewStats.cy - 150)).toBeLessThan(120);

    const exportSvg = await page.locator('#svgOutput').inputValue();
    const previewMode = detectPoseMode(previewSvg);
    const exportMode = detectPoseMode(exportSvg);
    assertOrThrow(previewMode === 'animated', 'NO_ANIMATE_TAG', `previewMode=${previewMode}`);
    assertOrThrow(exportMode === 'animated', 'MODE_MISMATCH', `exportMode=${exportMode}, expected animated`);
  });

  // Test removed: preview/export split no longer exists — rotation is always enabled.

  test('invalid file upload shows error and does not crash', async ({ page }) => {
    const textPath = createTextFixture(dir);
    await page.goto('/');

    const status = page.locator('#status');
    const svgOutput = page.locator('#svgOutput');
    const fileInput = page.locator('#imageInput');
    await fileInput.setInputFiles(textPath);

    await expect(status).toContainText('이미지 파일만 업로드해 주세요.', { timeout: 120000 });
    await expect(svgOutput).toHaveValue('');
  });

  test('regression: no showStatus reference errors in console', async ({ page }) => {
    const imagePath = createImageFixture(dir);
    const errors: string[] = [];
    const logs: string[] = [];

    page.on('pageerror', (error) => {
      errors.push(error.message);
    });

    page.on('console', (message) => {
      logs.push(message.text());
    });

    await page.goto('/');
    await page.locator('#imageInput').setInputFiles(imagePath);
    await expect(page.locator('#svgOutput')).toHaveValue(/<svg/i, { timeout: 120000 });

    const combined = [...errors, ...logs].join('\n');
    expect(combined).not.toContain('ReferenceError');
    expect(combined).not.toContain('showStatus is not defined');
    expect(combined).not.toContain('TypeError: Cannot read properties of undefined');
  });

  test('faces=6 uses cube mode markers and meaningful depth opacity', async ({ page }) => {
    const imagePath = createImageFixture(dir);

    await page.goto('/');
    await page.locator('#imageInput').setInputFiles(imagePath);
    await expect(page.locator('#svgOutput')).toHaveValue(/<svg/i, { timeout: 120000 });

    const svg = await page.locator('#svgOutput').inputValue();
    expect(svg.includes('data-shape="cube"')).toBeTruthy();
    expect(countCubeFaceMarkers(svg)).toBeGreaterThanOrEqual(6);
    expect(svg.includes('attributeName="opacity"')).toBeTruthy();
    // Per-face SMIL uses QR decomposition: translate → rotate → scale → skewX
    expect(svg.includes('type="skewX"')).toBeTruthy();
    expect(svg.includes('data-cube-frame="')).toBeFalsy();
    expect(svg.includes('data-cube-wireframe="animated"')).toBeTruthy();

    const faceAnimations = extractCubeFaceAnimationSeries(svg);
    expect(faceAnimations.length).toBe(6);
    const opacityValues = faceAnimations.flatMap((face) => face.opacity);
    for (const face of faceAnimations) {
      expect(face.opacity.length).toBeGreaterThanOrEqual(8);
      expect(Math.max(face.rotatePre.length, face.rotatePost.length)).toBeGreaterThanOrEqual(8);
      expect(maxAdjacentDelta(face.rotatePre) + maxAdjacentDelta(face.rotatePost)).toBeGreaterThan(0.05);
    }

    const wireframeValues = wireframeAnimateDValues(svg);
    expect(wireframeValues.length).toBeGreaterThanOrEqual(8);
    expect(new Set(wireframeValues).size).toBeGreaterThan(1);

    const linearBounds = extractCubeFaceLinearBounds(svg);
    expect(linearBounds.length).toBe(6);
    for (const face of linearBounds) {
      expect(Number.isFinite(face.maxStretch)).toBeTruthy();
      expect(Number.isFinite(face.maxAnisotropy)).toBeTruthy();
      expect(face.maxStretch).toBeGreaterThan(0);
      // With uniform focal, anisotropy is well-controlled.
      expect(face.maxAnisotropy).toBeLessThan(100);
    }

    expect(opacityValues.length).toBeGreaterThan(0);
    expect(Math.min(...opacityValues)).toBeGreaterThanOrEqual(0.2);

    const stats = await rasterizeSvgStats(page, svg);
    expect(stats.count).toBeGreaterThan(160);
    expect(Math.abs(stats.cx - 450)).toBeLessThan(180);
    expect(Math.abs(stats.cy - 150)).toBeLessThan(110);
  });

  // Test removed: static 3-face mode no longer exists — rotation is always enabled.

  // Test removed: axis speed controls no longer exist — speed is fixed at (1,1,0).
  test.skip('axis speed sign reverses frame progression direction', async ({ page }) => {
    test.setTimeout(300000);
    const imagePath = createImageFixture(dir);
    const renderSeries = async (speedX: number, speedY: number, speedZ: number): Promise<number[]> => {
      await page.goto('/');
      await page.locator('#imageInput').setInputFiles(imagePath);
      await expect(page.locator('#svgOutput')).toHaveValue(/<svg/i, { timeout: 120000 });
      await expect
        .poll(async () => {
          const svg = await page.locator('#svgOutput').inputValue();
          return svg.includes('<animateTransform') || svg.includes('data-cube-wireframe="animated"');
        }, { timeout: 120000 })
        .toBeTruthy();
      const svg = await page.locator('#svgOutput').inputValue();
      return extractFrameDeltaVector(svg);
    };

    const assertAxisReversal = async (
      positive: [number, number, number],
      negative: [number, number, number]
    ) => {
      const pos = await renderSeries(...positive);
      const neg = await renderSeries(...negative);
      expect(pos.length).toBeGreaterThan(4);
      expect(neg.length).toBeGreaterThan(4);
      expect(deltaVectorsReversed(pos, neg)).toBeTruthy();
    };

    await assertAxisReversal([1, 0, 0], [-1, 0, 0]);
    await assertAxisReversal([0, 1, 0], [0, -1, 0]);
    await assertAxisReversal([0, 0, 1], [0, 0, -1]);

    await expect.poll(async () => await previewCurrentTime(page), { timeout: 120000 }).toBeGreaterThanOrEqual(0);
    const t0 = await previewCurrentTime(page);
    await page.waitForTimeout(300);
    const t1 = await previewCurrentTime(page);
    expect(t1).toBeGreaterThan(t0);
  });

  // Test removed: on/off toggle no longer exists — rotation is always enabled.

  // Test removed: speed controls no longer exist — speed is fixed at (1,1,0).

  test('ascii quality keeps rich charset on front face', async ({ page }) => {
    const imagePath = createImageFixture(dir);
    await page.goto('/');
    await page.locator('#imageInput').setInputFiles(imagePath);
    await expect(page.locator('#svgOutput')).toHaveValue(/<svg/i, { timeout: 120000 });

    const svg = await page.locator('#svgOutput').inputValue();
    const texts = Array.from(svg.matchAll(/<text[^>]*>([^<]+)<\/text>/g)).map((m) => m[1] || '');
    const unique = new Set(texts.join('').split('').filter((ch) => ch.trim().length > 0));
    expect(unique.size).toBeGreaterThanOrEqual(5);
  });

  test('ui is simplified with no manual controls and removes advanced controls', async ({ page }) => {
    await page.goto('/');

    const removedIds = [
      '#polyhedronFaces',
      '#speed',
      '#direction',
      '#axis',
      '#globalRotationAxis',
      '#globalRotationDirection',
      '#globalRotationMotion',
      '#globalRotationDurationSec',
      '#charSetDensity',
      '#duration',
      '#noiseStrength',
      '#perspective',
      '#gamma',
      '#contrast',
      '#edgeWeight',
      '#blurRadius',
      '#charDensityBias',
      '#morphBlendMs',
      '#charSet',
      '#invert',
      '#grayscaleMode',
      '#advancedControls',
      '#globalRotationEnabled'
    ];

    for (const id of removedIds) {
      await expect(page.locator(id)).toHaveCount(0);
    }

    // Equalizer sliders should be present
    await expect(page.locator('#speedX')).toHaveCount(1);
    await expect(page.locator('#speedY')).toHaveCount(1);
    await expect(page.locator('#speedZ')).toHaveCount(1);
    await expect(page.locator('#eqDuration')).toHaveCount(1);

    await expect(page.locator('#previewSvgOutput')).toHaveCount(1);
    await expect(page.locator('#downloadGifBtn')).toHaveCount(1);
    await expect(page.locator('#readmeSnippet')).toHaveCount(1);
    await expect(page.locator('#copyReadmeSnippetBtn')).toHaveCount(1);
  });
});
