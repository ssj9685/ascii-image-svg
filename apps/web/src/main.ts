import './styles.css';
import { convertToAscii, type PortraitConfig, type ShapeType, type VerificationCheck, PerfMonitor, getAnimationPreset, ANIMATION_PRESETS } from '@core';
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
const shapeTypeSelect = document.getElementById('shapeType') as HTMLSelectElement;
const diagnosticsContent = document.getElementById('diagnosticsContent') as HTMLPreElement;
const diagnosticsWarnings = document.getElementById('diagnosticsWarnings') as HTMLDivElement;
const diagnosticsChecks = document.getElementById('diagnosticsChecks') as HTMLDivElement;

// Equalizer sliders
const speedXSlider = document.getElementById('speedX') as HTMLInputElement;
const speedYSlider = document.getElementById('speedY') as HTMLInputElement;
const speedZSlider = document.getElementById('speedZ') as HTMLInputElement;
const eqDurationSlider = document.getElementById('eqDuration') as HTMLInputElement;
const speedXBadge = document.getElementById('speedXBadge') as HTMLSpanElement;
const speedYBadge = document.getElementById('speedYBadge') as HTMLSpanElement;
const speedZBadge = document.getElementById('speedZBadge') as HTMLSpanElement;
const eqDurationBadge = document.getElementById('eqDurationBadge') as HTMLSpanElement;

const perfMonitor = new PerfMonitor();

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

const updateBadges = () => {
  speedXBadge.textContent = parseFloat(speedXSlider.value).toFixed(1);
  speedYBadge.textContent = parseFloat(speedYSlider.value).toFixed(1);
  speedZBadge.textContent = parseFloat(speedZSlider.value).toFixed(1);
  eqDurationBadge.textContent = `${parseFloat(eqDurationSlider.value).toFixed(1)}s`;
};

const updateStatusChips = () => {
  const shape = shapeTypeSelect.value || 'cube';
  const sx = parseFloat(speedXSlider.value);
  const sy = parseFloat(speedYSlider.value);
  const sz = parseFloat(speedZSlider.value);
  const items = [
    `shape: ${shape}`,
    `sx: ${sx} sy: ${sy} sz: ${sz}`
  ];
  statusChips.innerHTML = items.map((item) => `<span class="chip">${item}</span>`).join('');
};

const updateDiagnostics = (metrics: { renderDurationMs: number; svgSizeBytes: number; svgElementCount: number; gridCols: number; gridRows: number; warnings: string[] }) => {
  diagnosticsContent.textContent = [
    `render: ${metrics.renderDurationMs}ms`,
    `svgSize: ${(metrics.svgSizeBytes / 1024).toFixed(1)}KB`,
    `elements: ${metrics.svgElementCount}`,
    `grid: ${metrics.gridCols}x${metrics.gridRows}`
  ].join('\n');

  if (metrics.warnings.length) {
    diagnosticsWarnings.innerHTML = metrics.warnings
      .map(w => `<div class="diagnostics-warning">${w}</div>`)
      .join('');
  } else {
    diagnosticsWarnings.innerHTML = '';
  }
};

const displayVerificationChecks = (checks: VerificationCheck[]) => {
  if (!checks.length) {
    diagnosticsChecks.innerHTML = '';
    return;
  }
  diagnosticsChecks.innerHTML = checks
    .map(c => `<div class="diagnostics-check ${c.passed ? 'pass' : 'fail'}">${c.passed ? '\u2713' : '\u2717'} ${c.check}: ${c.detail}</div>`)
    .join('');
};

const setSliderValues = (sx: number, sy: number, sz: number, dur: number) => {
  speedXSlider.value = String(sx);
  speedYSlider.value = String(sy);
  speedZSlider.value = String(sz);
  eqDurationSlider.value = String(dur);
  updateBadges();
};

const buildConfig = (): PortraitConfig => {
  const selectedShape = (shapeTypeSelect.value || 'cube') as ShapeType;
  const sx = parseFloat(speedXSlider.value) || 0;
  const sy = parseFloat(speedYSlider.value) || 0;
  const sz = parseFloat(speedZSlider.value) || 0;
  const dur = parseFloat(eqDurationSlider.value) || 6;

  return {
    width: 900,
    height: 300,
    durationSec: dur,
    direction: 'cw',
    axis: 'xy',
    globalRotationEnabled: true,
    globalRotationSpeedX: sx,
    globalRotationSpeedY: sy,
    globalRotationSpeedZ: sz,
    polyhedronFaces: 6,
    polyhedronFrameCount: 72,
    globalRotationAxis: 'z',
    globalRotationDirection: 'cw',
    globalRotationDurationSec: dur,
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
    qualityPreset: 'face',
    shapeType: selectedShape
  };
};

const render = async () => {
  const requestId = ++renderRequestId;

  if (!isImageLoaded(currentImage)) {
    showStatus('이미지를 먼저 업로드하세요.');
    clearPreviewOutput();
    return;
  }

  showStatus('Generating SVG...');
  generateBtn.disabled = true;
  console.info('[ascii-image-svg] render start', { requestId });

  const session = perfMonitor.startRender();

  try {
    const config = buildConfig();
    console.info('[ascii-image-svg] config snapshot', {
      shape: config.shapeType,
      speedX: config.globalRotationSpeedX,
      speedY: config.globalRotationSpeedY,
      speedZ: config.globalRotationSpeedZ,
      width: config.width,
      height: config.height
    });

    const result = await convertToAscii({
      imageBitmap: currentImage,
      config
    });

    if (requestId !== renderRequestId) return;

    if (!result?.svg || !result.svg.includes('<svg')) {
      handleRenderError(new Error('SVG 생성 결과가 비어 있습니다.'));
      return;
    }

    const metrics = session.complete(result);
    console.info('[ascii-image-svg] render complete', {
      requestId,
      durationMs: metrics.renderDurationMs,
      svgSizeKB: (metrics.svgSizeBytes / 1024).toFixed(1),
      elements: metrics.svgElementCount
    });
    updateDiagnostics(metrics);

    // Display verification checks
    if (result.metadata.verificationChecks) {
      displayVerificationChecks(result.metadata.verificationChecks);
    }

    svgOutput.value = result.svg;
    previewSvgOutput.value = result.svg;
    renderPreview(result.svg, requestId);

    meta.textContent = [
      `chars=${result.metadata.asciiChars}`,
      `cols=${result.metadata.cols}`,
      `rows=${result.metadata.rows}`,
      `avg=${result.metadata.avgBrightness.toFixed(1)}`,
      `shape=${result.metadata.shapeType ?? result.metadata.shapeMode ?? 'cube'}`,
      `visibleFaces\u2248${result.metadata.visibleFaceCountAvg?.toFixed(2) ?? 'n/a'}`,
      `frameCount=${result.metadata.polyhedronFrameCount ?? 'n/a'}`,
      `render=${metrics.renderDurationMs}ms`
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

shapeTypeSelect.addEventListener('change', () => {
  updateStatusChips();
  scheduleRender();
});

// Equalizer slider listeners
for (const slider of [speedXSlider, speedYSlider, speedZSlider, eqDurationSlider]) {
  slider.addEventListener('input', () => {
    updateBadges();
    updateStatusChips();
    scheduleRender();
  });
}

// Preset button listeners
document.getElementById('presetRow')?.addEventListener('click', (event) => {
  const btn = (event.target as HTMLElement).closest('.preset-btn') as HTMLButtonElement | null;
  if (!btn) return;
  const presetName = btn.getAttribute('data-preset');
  if (!presetName) return;
  const preset = getAnimationPreset(presetName);
  if (preset) {
    setSliderValues(preset.speedX, preset.speedY, preset.speedZ, preset.durationSec);
    updateStatusChips();
    scheduleRender();
  }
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

// Unit 5: Global error boundary
window.addEventListener('error', (event) => {
  console.error('[ascii-image-svg] uncaught error:', {
    message: event.message,
    filename: event.filename,
    lineno: event.lineno,
    colno: event.colno,
    error: event.error
  });
});

window.addEventListener('unhandledrejection', (event) => {
  console.error('[ascii-image-svg] unhandled rejection:', {
    reason: event.reason
  });
});

updateBadges();
updateStatusChips();
showDefaultGuide();

window.addEventListener('beforeunload', () => {
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  if (gifObjectUrl) URL.revokeObjectURL(gifObjectUrl);
});
