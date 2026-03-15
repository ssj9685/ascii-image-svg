import './styles.css';
import { convertToAscii, type PortraitConfig } from '@core';
import { buildReadmeSnippet, generateGifFromAnimatedSvg } from './gif-export';

const DEBOUNCE_MS = 160;
const GIF_EXPORT_WIDTH = 720;
const GIF_EXPORT_HEIGHT = 240;
const GIF_EXPORT_COLOR_COUNT = 32;
const GIF_EXPORT_FILE = 'portrait-ascii.gif';

const imageInput = document.getElementById('imageInput') as HTMLInputElement;
const generateBtn = document.getElementById('generateBtn') as HTMLButtonElement;
const downloadBtn = document.getElementById('downloadBtn') as HTMLAnchorElement;
const downloadGifBtn = document.getElementById('downloadGifBtn') as HTMLAnchorElement;
const previewFrame = document.getElementById('previewFrame') as HTMLIFrameElement;
const svgOutput = document.getElementById('svgOutput') as HTMLTextAreaElement;
const previewSvgOutput = document.getElementById('previewSvgOutput') as HTMLTextAreaElement;
const readmeSnippetOutput = document.getElementById('readmeSnippet') as HTMLTextAreaElement;
const copyReadmeSnippetBtn = document.getElementById('copyReadmeSnippetBtn') as HTMLButtonElement;
const status = document.getElementById('status') as HTMLParagraphElement;
const meta = document.getElementById('meta') as HTMLPreElement;
const statusChips = document.getElementById('statusChips') as HTMLDivElement;

let currentImage: HTMLImageElement | null = null;
let objectUrl: string | null = null;
let gifObjectUrl: string | null = null;
let renderTimer: ReturnType<typeof setTimeout> | null = null;
let renderRequestId = 0;

const isImageLoaded = (image: HTMLImageElement | null): image is HTMLImageElement => {
  if (!image) return false;
  return image.naturalWidth > 0 && image.naturalHeight > 0;
};

const showStatus = (message: string) => {
  status.textContent = message;
  console.info(`[ascii-image-svg] ${message}`);
};

const readErrorMessage = (error: unknown, fallback = '알 수 없는 오류가 발생했습니다.'): string =>
  error instanceof Error && error.message ? error.message : fallback;

const clearGifOutput = () => {
  if (gifObjectUrl) {
    URL.revokeObjectURL(gifObjectUrl);
    gifObjectUrl = null;
  }
  readmeSnippetOutput.value = '';
  copyReadmeSnippetBtn.disabled = true;
  downloadGifBtn.style.display = 'none';
  downloadGifBtn.removeAttribute('href');
};

const clearPreviewOutput = () => {
  svgOutput.value = '';
  previewSvgOutput.value = '';
  previewFrame.srcdoc = '';
  downloadBtn.style.display = 'none';
  downloadBtn.removeAttribute('href');
  clearGifOutput();
};

const renderPreview = (svg: string, requestId: number) => {
  const nonce = `${Date.now()}-${requestId}`;
  const nextSrcdoc = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <style>
      html, body { width: 100%; height: 100%; margin: 0; background: #000; }
      body { display: grid; place-items: center; overflow: hidden; }
      svg { width: 100%; height: 100%; display: block; }
    </style>
  </head>
  <body>
    <!--preview:${nonce}-->
    ${svg}
    <!--preview:${nonce}-->
  </body>
</html>`;
  previewFrame.srcdoc = '';
  queueMicrotask(() => {
    if (requestId !== renderRequestId) return;
    previewFrame.srcdoc = nextSrcdoc;
  });
};

const handleRenderError = (error: unknown) => {
  const errorMessage = readErrorMessage(error);
  showStatus(`Error: ${errorMessage}`);
  console.error('[ascii-image-svg] render error:', error);
  clearPreviewOutput();
};

const updateStatusChips = () => {
  const items = [
    'mode: cube(6)',
    'rotation: constant-speed',
    'sx: 1 sy: 1 sz: 0'
  ];
  statusChips.innerHTML = items.map((item) => `<span class="chip">${item}</span>`).join('');
};

const buildConfig = (): PortraitConfig => ({
  width: 900,
  height: 300,
  durationSec: 6,
  direction: 'cw',
  axis: 'xy',
  globalRotationEnabled: true,
  globalRotationSpeedX: 1,
  globalRotationSpeedY: 1,
  globalRotationSpeedZ: 0,
  polyhedronFaces: 6,
  polyhedronFrameCount: 72,
  globalRotationAxis: 'z',
  globalRotationDirection: 'cw',
  globalRotationDurationSec: 6,
  globalRotationMotion: 'continuous',
  globalRotationPolyhedronFaces: 6,
  charSet: ' .,:;-=+*#%@',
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
  aspectPreserveMode: 'source',
  qualityPreset: 'face'
});

const render = async () => {
  const requestId = ++renderRequestId;

  if (!isImageLoaded(currentImage)) {
    showStatus('이미지를 먼저 업로드하세요.');
    clearPreviewOutput();
    return;
  }

  showStatus('Generating SVG...');
  generateBtn.disabled = true;

  try {
    const config = buildConfig();
    const result = await convertToAscii({
      imageBitmap: currentImage,
      config
    });

    if (requestId !== renderRequestId) return;

    if (!result?.svg || !result.svg.includes('<svg')) {
      handleRenderError(new Error('SVG 생성 결과가 비어 있습니다.'));
      return;
    }

    svgOutput.value = result.svg;
    previewSvgOutput.value = result.svg;
    renderPreview(result.svg, requestId);

    meta.textContent = [
      `chars=${result.metadata.asciiChars}`,
      `cols=${result.metadata.cols}`,
      `rows=${result.metadata.rows}`,
      `avg=${result.metadata.avgBrightness.toFixed(1)}`,
      `mode=${result.metadata.shapeMode ?? 'cube'}(6)`,
      `rotation=constant-speed`,
      `visibleFaces≈${result.metadata.visibleFaceCountAvg?.toFixed(2) ?? 'n/a'}`,
      `frameCount=${result.metadata.polyhedronFrameCount ?? 'n/a'}`,
      `sx=1 sy=1 sz=0`
    ].join('\n');

    const svgBlob = new Blob([result.svg], { type: 'image/svg+xml' });
    const nextUrl = URL.createObjectURL(svgBlob);
    if (objectUrl) URL.revokeObjectURL(objectUrl);

    objectUrl = nextUrl;
    downloadBtn.href = nextUrl;
    downloadBtn.style.display = 'inline-block';

    showStatus('Generating GIF fallback...');

    try {
      const gifResult = await generateGifFromAnimatedSvg(result.svg, {
        width: GIF_EXPORT_WIDTH,
        height: GIF_EXPORT_HEIGHT,
        durationSec: config.globalRotationDurationSec ?? config.durationSec,
        colorCount: GIF_EXPORT_COLOR_COUNT,
        repeat: 0,
        shouldCancel: () => requestId !== renderRequestId
      });

      if (requestId !== renderRequestId) return;

      const gifBytes = new Uint8Array(gifResult.bytes);
      const gifBlob = new Blob([gifBytes], { type: 'image/gif' });
      const nextGifUrl = URL.createObjectURL(gifBlob);
      if (gifObjectUrl) URL.revokeObjectURL(gifObjectUrl);
      gifObjectUrl = nextGifUrl;
      downloadGifBtn.href = nextGifUrl;
      downloadGifBtn.style.display = 'inline-block';
      readmeSnippetOutput.value = buildReadmeSnippet(GIF_EXPORT_FILE);
      copyReadmeSnippetBtn.disabled = false;
      showStatus('Done.');
    } catch (gifError) {
      if (requestId !== renderRequestId) return;
      clearGifOutput();
      const gifErrorMessage = readErrorMessage(gifError, 'GIF fallback generation failed.');
      showStatus(`Done. GIF fallback failed: ${gifErrorMessage}`);
      console.error('[ascii-image-svg] gif export error:', gifError);
    }
  } catch (error) {
    if (requestId === renderRequestId) handleRenderError(error);
  } finally {
    if (requestId === renderRequestId) generateBtn.disabled = false;
  }
};

const scheduleRender = () => {
  if (renderTimer) clearTimeout(renderTimer);
  if (!currentImage) return;
  renderTimer = setTimeout(() => {
    renderTimer = null;
    void render();
  }, DEBOUNCE_MS);
};

const readImage = (file: File): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);

    img.onload = () => {
      resolve(img);
      URL.revokeObjectURL(url);
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to load image'));
    };

    img.src = url;
  });

imageInput.addEventListener('change', async (event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;

  if (!file.type.startsWith('image/')) {
    currentImage = null;
    handleRenderError(new Error('이미지 파일만 업로드해 주세요.'));
    return;
  }

  try {
    currentImage = await readImage(file);
    if (!isImageLoaded(currentImage)) {
      throw new Error('이미지가 손상되었거나 로드되지 않았습니다.');
    }

    showStatus(`Loaded ${currentImage.naturalWidth}x${currentImage.naturalHeight}`);
    updateStatusChips();
    void render();
  } catch (error) {
    currentImage = null;
    handleRenderError(error);
  }
});

generateBtn.addEventListener('click', () => {
  void render();
});

copyReadmeSnippetBtn.addEventListener('click', async () => {
  const snippet = readmeSnippetOutput.value.trim();
  if (!snippet) return;
  try {
    await navigator.clipboard.writeText(snippet);
    showStatus('README snippet copied.');
  } catch (error) {
    const errorMessage = readErrorMessage(error, 'Failed to copy README snippet.');
    showStatus(errorMessage);
  }
});

const showDefaultGuide = () => {
  if (!currentImage) showStatus('Upload an image to start.');
};

updateStatusChips();
showDefaultGuide();

window.addEventListener('beforeunload', () => {
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  if (gifObjectUrl) URL.revokeObjectURL(gifObjectUrl);
});
