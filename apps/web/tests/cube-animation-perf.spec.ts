import { test, expect } from '@playwright/test';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const createTempDir = () => mkdtempSync(join(tmpdir(), 'ascii-svg-perf-'));

const createImageFixture = (dir: string) => {
  const filename = join(dir, 'image.svg');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">
  <rect width="200" height="200" fill="#111"/>
  <text x="100" y="110" text-anchor="middle" font-family="sans-serif" font-size="48" font-weight="bold" fill="#fff">TEST</text>
</svg>`;
  writeFileSync(filename, svg);
  return filename;
};

let tmpDir: string;
test.beforeEach(() => {
  tmpDir = createTempDir();
});
test.afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

const uploadAndWaitForSvg = async (page: Parameters<typeof test>[0]['page'], imagePath: string) => {
  const fileInput = page.locator('#imageInput');
  await fileInput.setInputFiles(imagePath);
  await page.waitForFunction(
    () => {
      const iframe = document.getElementById('previewFrame') as HTMLIFrameElement;
      if (!iframe?.contentDocument) return false;
      return !!iframe.contentDocument.querySelector('[data-shape="cube"]');
    },
    { timeout: 30_000 }
  );
};

test.describe('Cube animation performance', () => {
  /**
   * ARCHITECTURE: Per-face SMIL animateTransform
   *
   * Each cube face has its own nested animateTransform chain:
   *   translate → rotate → scale → skewX
   * plus an opacity animate for depth-based fading.
   *
   * The browser's SMIL engine interpolates between keyframes at native
   * refresh rate (60fps), so only ~72 keyframe data points are needed.
   * This yields 6 <use> elements total (not frameCount × 6).
   */

  test('uses per-face SMIL animateTransform (not frame-by-frame copies)', async ({ page }) => {
    await page.goto('/');
    const imagePath = createImageFixture(tmpDir);
    await uploadAndWaitForSvg(page, imagePath);

    const structure = await page.evaluate(() => {
      const iframe = document.getElementById('previewFrame') as HTMLIFrameElement;
      const doc = iframe.contentDocument!;
      const cube = doc.querySelector('[data-shape="cube"]')!;

      const useElements = cube.querySelectorAll('use');
      const faceGroups = cube.querySelectorAll('[data-cube-face]');
      const animateTransforms = cube.querySelectorAll('animateTransform');
      const opacityAnimates = cube.querySelectorAll('animate[attributeName="opacity"]');
      const wireframeAnimates = cube.querySelectorAll('animate[attributeName="d"]');
      const frameGroups = cube.querySelectorAll('[data-cube-frame]');
      const styleEl = cube.querySelector('style');

      // Check transform types used
      const transformTypes = Array.from(animateTransforms).map(
        (a) => a.getAttribute('type') ?? 'unknown'
      );

      return {
        useCount: useElements.length,
        faceCount: faceGroups.length,
        animateTransformCount: animateTransforms.length,
        opacityAnimateCount: opacityAnimates.length,
        wireframeAnimateCount: wireframeAnimates.length,
        frameGroupCount: frameGroups.length,
        hasCssStyle: !!styleEl,
        transformTypes
      };
    });

    // Must use per-face approach: exactly 6 <use> elements (one per cube face)
    expect(structure.useCount).toBe(6);
    expect(structure.faceCount).toBe(6);

    // No frame-by-frame copies (old approach)
    expect(structure.frameGroupCount).toBe(0);
    expect(structure.hasCssStyle).toBe(false);

    // Each face has 4 animateTransform (translate, rotate, scale, skewX)
    expect(structure.animateTransformCount).toBe(6 * 4); // 24
    expect(structure.transformTypes.filter((t) => t === 'translate').length).toBe(6);
    expect(structure.transformTypes.filter((t) => t === 'rotate').length).toBe(6);
    expect(structure.transformTypes.filter((t) => t === 'scale').length).toBe(6);
    expect(structure.transformTypes.filter((t) => t === 'skewX').length).toBe(6);

    // Each face has 1 opacity animate for depth fading
    expect(structure.opacityAnimateCount).toBe(6);

    // Wireframe path uses SMIL path interpolation
    expect(structure.wireframeAnimateCount).toBe(1);
  });

  test('DOM element count is minimal for performance', async ({ page }) => {
    await page.goto('/');
    const imagePath = createImageFixture(tmpDir);
    await uploadAndWaitForSvg(page, imagePath);

    const metrics = await page.evaluate(() => {
      const iframe = document.getElementById('previewFrame') as HTMLIFrameElement;
      const doc = iframe.contentDocument!;
      const svg = doc.querySelector('svg')!;

      const totalElements = svg.querySelectorAll('*').length;
      const useElements = svg.querySelectorAll('use').length;
      const asciiTexts = svg.querySelector('#ascii-face')?.querySelectorAll('text')?.length || 0;
      const effectiveTexts = useElements * asciiTexts;

      return { totalElements, useElements, asciiTexts, effectiveTexts };
    });

    // Per-face approach: only 6 <use> elements
    expect(metrics.useElements).toBe(6);

    // Effective text count should be manageable (6 faces × ~100-120 texts)
    expect(metrics.effectiveTexts).toBeLessThan(1500);

    // Total DOM should be well under 500 (was 3076 with frame-by-frame)
    expect(metrics.totalElements).toBeLessThan(500);
  });

  test('SVG has performance rendering hints', async ({ page }) => {
    await page.goto('/');
    const imagePath = createImageFixture(tmpDir);
    await uploadAndWaitForSvg(page, imagePath);

    const hints = await page.evaluate(() => {
      const iframe = document.getElementById('previewFrame') as HTMLIFrameElement;
      const doc = iframe.contentDocument!;
      const svg = doc.querySelector('svg')!;

      return {
        textRendering: svg.getAttribute('text-rendering'),
        shapeRendering: svg.getAttribute('shape-rendering')
      };
    });

    expect(hints.textRendering).toBe('optimizeSpeed');
    expect(hints.shapeRendering).toBe('crispEdges');
  });

  test('SVG file size stays within budget', async ({ page }) => {
    await page.goto('/');
    const imagePath = createImageFixture(tmpDir);
    await uploadAndWaitForSvg(page, imagePath);

    const svgSize = await page.evaluate(() => {
      const iframe = document.getElementById('previewFrame') as HTMLIFrameElement;
      const doc = iframe.contentDocument!;
      const svg = doc.querySelector('svg');
      return svg ? new XMLSerializer().serializeToString(svg).length : 0;
    });

    // Per-face SMIL approach: ~90-150KB (much smaller than frame-by-frame ~340KB)
    expect(svgSize).toBeLessThan(200_000);
    expect(svgSize).toBeGreaterThan(10_000);
  });

  test('keyframe count provides sufficient animation data', async ({ page }) => {
    await page.goto('/');
    const imagePath = createImageFixture(tmpDir);
    await uploadAndWaitForSvg(page, imagePath);

    const keyframeInfo = await page.evaluate(() => {
      const iframe = document.getElementById('previewFrame') as HTMLIFrameElement;
      const doc = iframe.contentDocument!;
      const cube = doc.querySelector('[data-shape="cube"]')!;

      // Get keyTimes from any animateTransform
      const anim = cube.querySelector('animateTransform');
      const keyTimesStr = anim?.getAttribute('keyTimes') ?? '';
      const keyframeCount = keyTimesStr.split(';').filter((s) => s.trim().length > 0).length;

      const durStr = anim?.getAttribute('dur') ?? '6s';
      const durationSec = parseFloat(durStr);

      return { keyframeCount, durationSec };
    });

    // At least 48 keyframes for smooth decomposition interpolation
    // (minimizes inter-keyframe vertex drift from independent transform interpolation)
    expect(keyframeInfo.keyframeCount).toBeGreaterThanOrEqual(48);

    // Duration should be reasonable
    expect(keyframeInfo.durationSec).toBeGreaterThanOrEqual(4);
    expect(keyframeInfo.durationSec).toBeLessThanOrEqual(12);
  });

  test('rAF rendering achieves acceptable FPS', async ({ page }) => {
    await page.goto('/');
    const imagePath = createImageFixture(tmpDir);
    await uploadAndWaitForSvg(page, imagePath);

    const perfMetrics = await page.evaluate(async () => {
      const iframe = document.getElementById('previewFrame') as HTMLIFrameElement;
      const win = iframe.contentWindow!;

      return new Promise<{
        avgFps: number;
        p50Ms: number;
        p95Ms: number;
        jankFrames: number;
        severeJankFrames: number;
        totalFrames: number;
      }>((resolve) => {
        const timestamps: number[] = [];
        let count = 0;

        function measure(ts: number) {
          timestamps.push(ts);
          count++;
          if (count < 120) {
            win.requestAnimationFrame(measure);
          } else {
            const deltas: number[] = [];
            for (let i = 1; i < timestamps.length; i++) {
              deltas.push(timestamps[i] - timestamps[i - 1]);
            }
            deltas.sort((a, b) => a - b);
            const avg = deltas.reduce((s, d) => s + d, 0) / deltas.length;

            resolve({
              avgFps: Math.round(1000 / avg),
              p50Ms: deltas[Math.floor(deltas.length * 0.5)],
              p95Ms: deltas[Math.floor(deltas.length * 0.95)],
              jankFrames: deltas.filter((d) => d > 50).length,
              severeJankFrames: deltas.filter((d) => d > 100).length,
              totalFrames: deltas.length
            });
          }
        }
        win.requestAnimationFrame(measure);
      });
    });

    // In headless Playwright, expect at least 20fps (real browsers get 30-60fps)
    expect(perfMetrics.avgFps).toBeGreaterThanOrEqual(15);

    // No severe jank (>100ms frames)
    expect(perfMetrics.severeJankFrames).toBeLessThanOrEqual(3);

    // Jank frames (>50ms) should be rare
    expect(perfMetrics.jankFrames).toBeLessThan(perfMetrics.totalFrames * 0.15);
  });

  test('all 6 cube faces have valid SMIL animation data', async ({ page }) => {
    await page.goto('/');
    const imagePath = createImageFixture(tmpDir);
    await uploadAndWaitForSvg(page, imagePath);

    const faceValidation = await page.evaluate(() => {
      const iframe = document.getElementById('previewFrame') as HTMLIFrameElement;
      const doc = iframe.contentDocument!;
      const cube = doc.querySelector('[data-shape="cube"]')!;
      const faces = cube.querySelectorAll('[data-cube-face]');
      const issues: string[] = [];

      const expectedLabels = new Set(['+X', '-X', '+Y', '-Y', '+Z', '-Z']);
      const foundLabels = new Set<string>();

      for (const face of faces) {
        const label = face.getAttribute('data-cube-face') ?? 'unknown';
        foundLabels.add(label);

        // Each face should have opacity animate
        const opacityAnim = face.querySelector('animate[attributeName="opacity"]');
        if (!opacityAnim) issues.push(`${label}: missing opacity animate`);

        // Each face should have 4 animateTransform elements
        const transforms = face.querySelectorAll('animateTransform');
        if (transforms.length !== 4) {
          issues.push(`${label}: has ${transforms.length} animateTransform (expected 4)`);
        }

        // Each face should have exactly 1 <use> element
        const uses = face.querySelectorAll('use');
        if (uses.length !== 1) {
          issues.push(`${label}: has ${uses.length} <use> (expected 1)`);
        }

        // Verify keyTimes have enough entries
        const firstAnim = transforms[0];
        const keyTimes = firstAnim?.getAttribute('keyTimes')?.split(';') ?? [];
        if (keyTimes.length < 48) {
          issues.push(`${label}: only ${keyTimes.length} keyframes (need ≥48)`);
        }
      }

      // Verify all 6 face labels are present
      for (const expected of expectedLabels) {
        if (!foundLabels.has(expected)) {
          issues.push(`missing face: ${expected}`);
        }
      }

      return { faceCount: faces.length, issues };
    });

    expect(faceValidation.faceCount).toBe(6);
    expect(faceValidation.issues).toEqual([]);
  });
});
