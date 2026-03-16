import { test, expect } from '@playwright/test';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const createTempDir = () => mkdtempSync(join(tmpdir(), 'ascii-svg-shapes-'));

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

const uploadAndSelectShape = async (
  page: Parameters<typeof test>[0]['page'],
  imagePath: string,
  shapeType: string
) => {
  await page.goto('/');
  await page.selectOption('#shapeType', shapeType);
  const fileInput = page.locator('#imageInput');
  await fileInput.setInputFiles(imagePath);
  await page.waitForFunction(
    (shape) => {
      const iframe = document.getElementById('previewFrame') as HTMLIFrameElement;
      if (!iframe?.contentDocument) return false;
      return !!iframe.contentDocument.querySelector(`[data-shape="${shape}"]`);
    },
    shapeType,
    { timeout: 30_000 }
  );
};

test.describe('Shape type selection', () => {
  test('cube renders with 6 faces by default', async ({ page }) => {
    await page.goto('/');
    const imagePath = createImageFixture(tmpDir);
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

    const faceCount = await page.evaluate(() => {
      const iframe = document.getElementById('previewFrame') as HTMLIFrameElement;
      const doc = iframe.contentDocument!;
      return doc.querySelectorAll('[data-cube-face]').length;
    });
    expect(faceCount).toBe(6);
  });

  for (const { shape, expectedFaces } of [
    { shape: 'tetrahedron', expectedFaces: 4 },
    { shape: 'octahedron', expectedFaces: 8 },
    { shape: 'dodecahedron', expectedFaces: 12 },
    { shape: 'icosahedron', expectedFaces: 20 }
  ]) {
    test(`${shape} renders with ${expectedFaces} faces and wireframe`, async ({ page }) => {
      const imagePath = createImageFixture(tmpDir);
      await uploadAndSelectShape(page, imagePath, shape);

      const result = await page.evaluate((s) => {
        const iframe = document.getElementById('previewFrame') as HTMLIFrameElement;
        const doc = iframe.contentDocument!;
        const shapeEl = doc.querySelector(`[data-shape="${s}"]`);
        const faceCount = parseInt(shapeEl?.getAttribute('data-face-count') ?? '0', 10);
        const faces = doc.querySelectorAll('[data-shape-face]').length;
        const wireframe = doc.querySelector('[data-shape-wireframe]');
        const hasWireframe = !!wireframe;
        const wireframeHasAnimation = !!wireframe?.querySelector('animate[attributeName="d"]');
        return { faceCount, faces, hasWireframe, wireframeHasAnimation };
      }, shape);

      expect(result.faceCount).toBe(expectedFaces);
      expect(result.faces).toBe(expectedFaces);
      expect(result.hasWireframe).toBe(true);
      expect(result.wireframeHasAnimation).toBe(true);
    });
  }

  test('shape selector dropdown exists with all options', async ({ page }) => {
    await page.goto('/');
    const options = await page.locator('#shapeType option').allTextContents();
    expect(options).toContain('Cube (6 faces)');
    expect(options).toContain('Tetrahedron (4 faces)');
    expect(options).toContain('Octahedron (8 faces)');
    expect(options).toContain('Dodecahedron (12 faces)');
    expect(options).toContain('Icosahedron (20 faces)');
  });
});
