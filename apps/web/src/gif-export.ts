import { GIFEncoder, applyPalette, quantize } from 'gifenc';

type AnimatedAttribute = 'transform' | 'd' | 'opacity';
type AnimatedTransformType = 'translate' | 'rotate' | 'scale' | 'skewX' | 'skewY' | 'matrix';

const DEFAULT_GIF_FILE = 'portrait-ascii.gif';
const DEFAULT_COLOR_COUNT = 32;
const XML_MIME = 'image/svg+xml';

const isAnimatedAttribute = (value: string | null): value is AnimatedAttribute =>
  value === 'transform' || value === 'd' || value === 'opacity';

const isAnimatedTransformType = (value: string | null): value is AnimatedTransformType =>
  value === 'translate' ||
  value === 'rotate' ||
  value === 'scale' ||
  value === 'skewX' ||
  value === 'skewY' ||
  value === 'matrix';

const parseSvgDocument = (svg: string): Document => {
  const doc = new DOMParser().parseFromString(svg, XML_MIME);
  const parseError =
    doc.documentElement.nodeName.toLowerCase() === 'parsererror' || doc.querySelector('parsererror');
  if (parseError) {
    throw new Error('Invalid SVG input');
  }
  return doc;
};

const parseValues = (raw: string): string[] =>
  raw
    .split(';')
    .map((value) => value.trim())
    .filter((value) => value.length > 0);

const stripLoopClosingFrame = (values: string[]): string[] => {
  if (values.length > 1 && values[0] === values[values.length - 1]) {
    return values.slice(0, -1);
  }
  return values;
};

const pickFrameValue = (values: string[], frameIndex: number): string => {
  const normalized = stripLoopClosingFrame(values);
  const source = normalized.length ? normalized : values;
  if (!source.length) {
    return '';
  }
  const index = Math.max(0, frameIndex) % source.length;
  return source[index] || source[0] || '';
};

export interface ExtractedAnimatedSeries {
  frameCount: number;
  transformSeries: string[][];
  dSeries: string[][];
  opacitySeries: string[][];
}

export const extractAnimatedSeries = (svg: string): ExtractedAnimatedSeries => {
  const doc = parseSvgDocument(svg);
  const animations = Array.from(doc.querySelectorAll('animate[attributeName][values]'));
  const transformAnimations = Array.from(doc.querySelectorAll('animateTransform[type][values]'));
  const transformSeries: string[][] = [];
  const dSeries: string[][] = [];
  const opacitySeries: string[][] = [];
  const lengths: number[] = [];

  for (const animate of animations) {
    const attribute = animate.getAttribute('attributeName');
    if (!isAnimatedAttribute(attribute)) {
      continue;
    }
    const values = parseValues(animate.getAttribute('values') || '');
    const effective = stripLoopClosingFrame(values);
    lengths.push(effective.length || values.length || 1);
    if (attribute === 'transform') {
      transformSeries.push(values);
      continue;
    }

    if (attribute === 'd') {
      dSeries.push(values);
      continue;
    }

    opacitySeries.push(values);
  }

  for (const animateTransform of transformAnimations) {
    if (!isAnimatedTransformType(animateTransform.getAttribute('type'))) {
      continue;
    }
    const values = parseValues(animateTransform.getAttribute('values') || '');
    const effective = stripLoopClosingFrame(values);
    lengths.push(effective.length || values.length || 1);
    transformSeries.push(values);
  }

  return {
    frameCount: Math.max(1, ...lengths),
    transformSeries,
    dSeries,
    opacitySeries
  };
};

export const materializeFrameSvg = (svg: string, frameIndex: number): string => {
  const doc = parseSvgDocument(svg);
  const transformAnimations = Array.from(doc.querySelectorAll('animateTransform[type]'));
  const animations = Array.from(doc.querySelectorAll('animate'));

  for (const animateTransform of transformAnimations) {
    const transformType = animateTransform.getAttribute('type');
    if (!isAnimatedTransformType(transformType)) {
      animateTransform.remove();
      continue;
    }
    const parent = animateTransform.parentElement;
    if (parent) {
      const values = parseValues(animateTransform.getAttribute('values') || '');
      const frameValue = pickFrameValue(values, frameIndex);
      if (frameValue) {
        const transformValue =
          transformType === 'matrix' ? `matrix(${frameValue})` : `${transformType}(${frameValue})`;
        parent.setAttribute('transform', transformValue);
      }
    }
    animateTransform.remove();
  }

  for (const animate of animations) {
    const attribute = animate.getAttribute('attributeName');
    const parent = animate.parentElement;
    if (parent && isAnimatedAttribute(attribute)) {
      const values = parseValues(animate.getAttribute('values') || '');
      const frameValue = pickFrameValue(values, frameIndex);
      if (frameValue) {
        parent.setAttribute(attribute, frameValue);
      }
    }
    animate.remove();
  }

  for (const node of Array.from(doc.querySelectorAll('animateTransform, animateMotion, set'))) {
    node.remove();
  }

  return new XMLSerializer().serializeToString(doc.documentElement);
};

const loadImageFromUrl = async (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Failed to decode SVG frame'));
    image.src = url;
  });

export const rasterizeSvgToImageData = async (
  frameSvg: string,
  width: number,
  height: number
): Promise<ImageData> => {
  const blob = new Blob([frameSvg], { type: `${XML_MIME};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  try {
    const image = await loadImageFromUrl(url);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Canvas context unavailable');
    }
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height);
  } finally {
    URL.revokeObjectURL(url);
  }
};

export interface EncodeGifOptions {
  width: number;
  height: number;
  durationSec: number;
  colorCount?: number;
  repeat?: number;
}

export const encodeGif = (frames: ImageData[], options: EncodeGifOptions): Uint8Array<ArrayBuffer> => {
  if (!frames.length) {
    throw new Error('No frames to encode');
  }

  const colorCount = Math.max(2, Math.min(256, Math.round(options.colorCount ?? DEFAULT_COLOR_COUNT)));
  const durationSec = Math.max(0.1, options.durationSec);
  const delayMs = Math.max(20, Math.round((durationSec * 1000) / frames.length));
  const repeat = options.repeat ?? 0;

  const encoder = GIFEncoder();

  for (let index = 0; index < frames.length; index += 1) {
    const frame = frames[index];
    const palette = quantize(frame.data, colorCount, { format: 'rgb565' });
    const pixels = applyPalette(frame.data, palette, 'rgb565');
    encoder.writeFrame(pixels, options.width, options.height, {
      palette,
      delay: delayMs,
      repeat: index === 0 ? repeat : undefined
    });
  }

  encoder.finish();
  const bytes = encoder.bytes();
  return new Uint8Array(bytes);
};

export interface GenerateGifFromSvgOptions extends EncodeGifOptions {
  shouldCancel?: () => boolean;
}

export const generateGifFromAnimatedSvg = async (
  svg: string,
  options: GenerateGifFromSvgOptions
): Promise<{ bytes: Uint8Array; frameCount: number }> => {
  const { frameCount } = extractAnimatedSeries(svg);
  const totalFrames = Math.max(1, frameCount);
  const frames: ImageData[] = [];

  for (let index = 0; index < totalFrames; index += 1) {
    if (options.shouldCancel?.()) {
      throw new Error('GIF generation cancelled');
    }
    const frameSvg = materializeFrameSvg(svg, index);
    const imageData = await rasterizeSvgToImageData(frameSvg, options.width, options.height);
    frames.push(imageData);
  }

  const bytes = encodeGif(frames, options);
  return { bytes, frameCount: totalFrames };
};

export const buildReadmeSnippet = (gifFileName = DEFAULT_GIF_FILE): string => {
  const normalized = gifFileName.trim() || DEFAULT_GIF_FILE;
  const relativePath = normalized.startsWith('./') || normalized.startsWith('/') ? normalized : `./${normalized}`;
  return `![ASCII Cube](${relativePath})`;
};
