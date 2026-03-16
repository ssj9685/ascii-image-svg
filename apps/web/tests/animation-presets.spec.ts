import { test, expect } from '@playwright/test';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const createTempDir = () => mkdtempSync(join(tmpdir(), 'ascii-svg-presets-'));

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
      return !!iframe.contentDocument.querySelector('svg');
    },
    { timeout: 30_000 }
  );
};

test.describe('Animation preset selection', () => {
  test('preset buttons exist for all presets', async ({ page }) => {
    await page.goto('/');
    const buttons = await page.locator('.preset-btn').allTextContents();
    expect(buttons).toContain('Default');
    expect(buttons).toContain('Slow');
    expect(buttons).toContain('Fast');
    expect(buttons).toContain('Wobble');
    expect(buttons).toContain('Tumble');
    expect(buttons).toContain('Yaw');
    expect(buttons).toContain('Roll');
    expect(buttons).toContain('Orbit');
  });

  test('clicking preset button sets slider values', async ({ page }) => {
    await page.goto('/');

    // Click the "Fast" preset (fast-spin: sx=1.8, sy=1.5, sz=0.5, dur=4)
    await page.click('.preset-btn[data-preset="fast-spin"]');

    const sx = await page.locator('#speedX').inputValue();
    const sy = await page.locator('#speedY').inputValue();
    const sz = await page.locator('#speedZ').inputValue();
    const dur = await page.locator('#eqDuration').inputValue();

    expect(parseFloat(sx)).toBeCloseTo(1.8, 1);
    expect(parseFloat(sy)).toBeCloseTo(1.5, 1);
    expect(parseFloat(sz)).toBeCloseTo(0.5, 1);
    expect(parseFloat(dur)).toBeCloseTo(4, 1);
  });

  test('changing preset produces different SVG animation', async ({ page }) => {
    await page.goto('/');
    const imagePath = createImageFixture(tmpDir);
    await uploadAndWaitForSvg(page, imagePath);

    // Get SVG with default settings
    const defaultSvg = await page.evaluate(() => {
      return (document.getElementById('svgOutput') as HTMLTextAreaElement).value;
    });

    // Click fast-spin preset
    await page.click('.preset-btn[data-preset="fast-spin"]');
    await page.waitForFunction(
      (prevSvg) => {
        const current = (document.getElementById('svgOutput') as HTMLTextAreaElement).value;
        return current.length > 0 && current !== prevSvg;
      },
      defaultSvg,
      { timeout: 30_000 }
    );

    const fastSpinSvg = await page.evaluate(() => {
      return (document.getElementById('svgOutput') as HTMLTextAreaElement).value;
    });

    expect(fastSpinSvg).not.toBe(defaultSvg);
    expect(fastSpinSvg).toContain('<svg');
  });

  test('equalizer sliders exist and have correct defaults', async ({ page }) => {
    await page.goto('/');

    await expect(page.locator('#speedX')).toHaveCount(1);
    await expect(page.locator('#speedY')).toHaveCount(1);
    await expect(page.locator('#speedZ')).toHaveCount(1);
    await expect(page.locator('#eqDuration')).toHaveCount(1);

    const sx = await page.locator('#speedX').inputValue();
    const sy = await page.locator('#speedY').inputValue();
    const sz = await page.locator('#speedZ').inputValue();
    const dur = await page.locator('#eqDuration').inputValue();

    expect(parseFloat(sx)).toBe(1);
    expect(parseFloat(sy)).toBe(1);
    expect(parseFloat(sz)).toBe(0);
    expect(parseFloat(dur)).toBe(6);
  });
});
