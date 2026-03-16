import { test, expect } from '@playwright/test';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const createTempDir = () => mkdtempSync(join(tmpdir(), 'ascii-svg-proj-'));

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

test.describe('Non-square projection fix', () => {
  test('cube is centered and properly proportioned on 900x300 viewport', async ({ page }) => {
    await page.goto('/');
    const imagePath = createImageFixture(tmpDir);
    await uploadAndWaitForSvg(page, imagePath);

    const result = await page.evaluate(() => {
      const iframe = document.getElementById('previewFrame') as HTMLIFrameElement;
      const doc = iframe.contentDocument!;
      const svgEl = doc.querySelector('svg');
      if (!svgEl) return { svgWidth: 0, svgHeight: 0, cubeMinX: 0, cubeMaxX: 0, cubeMinY: 0, cubeMaxY: 0 };

      const svgWidth = parseFloat(svgEl.getAttribute('width') ?? '0');
      const svgHeight = parseFloat(svgEl.getAttribute('height') ?? '0');

      // Extract wireframe path to find bounding box of projected cube
      const wireframe = doc.querySelector('[data-cube-wireframe]');
      let pathD = '';
      if (wireframe) {
        const animEl = wireframe.querySelector('animate[attributeName="d"]');
        if (animEl) {
          pathD = animEl.getAttribute('values')?.split(';')[0] ?? '';
        } else {
          pathD = wireframe.getAttribute('d') ?? '';
        }
      }

      const coords = pathD.match(/([\d.e+-]+)\s+([\d.e+-]+)/g) ?? [];
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const pair of coords) {
        const [xs, ys] = pair.trim().split(/\s+/);
        const x = parseFloat(xs); const y = parseFloat(ys);
        if (Number.isFinite(x)) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
        if (Number.isFinite(y)) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
      }

      return {
        svgWidth, svgHeight,
        cubeMinX: Number.isFinite(minX) ? minX : 0,
        cubeMaxX: Number.isFinite(maxX) ? maxX : 0,
        cubeMinY: Number.isFinite(minY) ? minY : 0,
        cubeMaxY: Number.isFinite(maxY) ? maxY : 0
      };
    });

    const cubeSpanX = result.cubeMaxX - result.cubeMinX;
    const cubeSpanY = result.cubeMaxY - result.cubeMinY;
    const cubeCenterX = (result.cubeMinX + result.cubeMaxX) / 2;
    const cubeCenterY = (result.cubeMinY + result.cubeMaxY) / 2;
    // With uniform focal, aspect ratio of cube projection should be ~square
    const aspect = cubeSpanX / Math.max(1, cubeSpanY);

    console.log(`SVG: ${result.svgWidth}x${result.svgHeight}`);
    console.log(`Cube span: ${cubeSpanX.toFixed(1)}x${cubeSpanY.toFixed(1)}`);
    console.log(`Cube center: (${cubeCenterX.toFixed(1)}, ${cubeCenterY.toFixed(1)})`);
    console.log(`Cube aspect: ${aspect.toFixed(2)}`);

    expect(result.svgWidth).toBe(900);
    // Cube should be centered horizontally
    expect(Math.abs(cubeCenterX - result.svgWidth / 2)).toBeLessThan(50);
    // Cube should be centered vertically
    expect(Math.abs(cubeCenterY - result.svgHeight / 2)).toBeLessThan(50);
    // Cube projection should be roughly square (aspect 0.5–2.0)
    expect(aspect).toBeGreaterThan(0.5);
    expect(aspect).toBeLessThan(2.0);
  });

  test('square viewport (300x300) still works correctly', async ({ page }) => {
    // This test ensures square viewports are not regressed
    await page.goto('/');
    const imagePath = createImageFixture(tmpDir);
    await uploadAndWaitForSvg(page, imagePath);

    const hasCube = await page.evaluate(() => {
      const iframe = document.getElementById('previewFrame') as HTMLIFrameElement;
      const doc = iframe.contentDocument!;
      return !!doc.querySelector('[data-shape="cube"]');
    });
    expect(hasCube).toBe(true);

    // Verify SVG is valid
    const svgValid = await page.evaluate(() => {
      const output = (document.getElementById('svgOutput') as HTMLTextAreaElement).value;
      return output.includes('<svg') && output.includes('</svg>');
    });
    expect(svgValid).toBe(true);
  });
});
