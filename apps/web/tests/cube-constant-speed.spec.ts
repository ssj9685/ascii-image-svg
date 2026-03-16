import { test, expect } from '@playwright/test';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const createTempDir = () => mkdtempSync(join(tmpdir(), 'ascii-svg-monitor-'));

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

test.describe('Cube constant-speed rotation monitoring', () => {
  /**
   * REQUIREMENT 1: Constant-speed rotation
   *
   * The cube must rotate at constant angular velocity (linear angle progression).
   * Verified by checking that SMIL keyTimes are uniformly distributed.
   */
  test('keyTimes are uniformly distributed (constant speed)', async ({ page }) => {
    await page.goto('/');
    const imagePath = createImageFixture(tmpDir);
    await uploadAndWaitForSvg(page, imagePath);

    const result = await page.evaluate(() => {
      const iframe = document.getElementById('previewFrame') as HTMLIFrameElement;
      const doc = iframe.contentDocument!;
      const cube = doc.querySelector('[data-shape="cube"]')!;
      const anim = cube.querySelector('animateTransform');
      const keyTimesStr = anim?.getAttribute('keyTimes') ?? '';
      const keyTimes = keyTimesStr.split(';').map(Number);

      if (keyTimes.length < 3) return { uniform: false, maxDeviation: 1, count: 0 };

      // Uniform spacing means each step is 1/N
      const expectedStep = 1 / (keyTimes.length - 1);
      let maxDeviation = 0;
      for (let i = 0; i < keyTimes.length; i++) {
        const expected = i * expectedStep;
        const deviation = Math.abs(keyTimes[i] - expected);
        if (deviation > maxDeviation) maxDeviation = deviation;
      }

      return {
        uniform: maxDeviation < 0.001,
        maxDeviation,
        count: keyTimes.length
      };
    });

    expect(result.uniform).toBe(true);
    expect(result.count).toBeGreaterThanOrEqual(48);
  });

  /**
   * REQUIREMENT 2: Speed controls exist as equalizer sliders, no rotation checkbox
   */
  test('speed controls exist as equalizer sliders', async ({ page }) => {
    await page.goto('/');

    const controls = await page.evaluate(() => ({
      speedX: !!document.getElementById('speedX'),
      speedY: !!document.getElementById('speedY'),
      speedZ: !!document.getElementById('speedZ'),
      eqDuration: !!document.getElementById('eqDuration'),
      rotationCheckbox: !!document.getElementById('globalRotationEnabled')
    }));

    expect(controls.speedX).toBe(true);
    expect(controls.speedY).toBe(true);
    expect(controls.speedZ).toBe(true);
    expect(controls.eqDuration).toBe(true);
    expect(controls.rotationCheckbox).toBe(false);
  });

  /**
   * REQUIREMENT 3: Cube shape stability - vertices align accurately
   *
   * A stable cube has:
   * - 8 vertices projected to 2D
   * - 12 edges connecting them
   * - All 6 faces with valid animation data
   * - The wireframe path contains exactly 12 M...L segments
   */
  test('cube wireframe has correct geometry (8 vertices, 12 edges)', async ({ page }) => {
    await page.goto('/');
    const imagePath = createImageFixture(tmpDir);
    await uploadAndWaitForSvg(page, imagePath);

    const geometry = await page.evaluate(() => {
      const iframe = document.getElementById('previewFrame') as HTMLIFrameElement;
      const doc = iframe.contentDocument!;
      const cube = doc.querySelector('[data-shape="cube"]')!;
      const wireframe = cube.querySelector('[data-cube-wireframe]');
      const dAttr = wireframe?.getAttribute('d') ?? '';

      // Count M...L segments (each is an edge)
      const edgeSegments = dAttr.match(/M\s/g);
      const edgeCount = edgeSegments ? edgeSegments.length : 0;

      // Extract unique vertex positions from M and L commands
      const coords = dAttr.match(/[\d.-]+\s[\d.-]+/g) ?? [];
      const uniqueVertices = new Set<string>();
      for (const coord of coords) {
        const [x, y] = coord.split(/\s+/).map((v) => Math.round(Number(v) * 10) / 10);
        uniqueVertices.add(`${x},${y}`);
      }

      return {
        edgeCount,
        vertexCount: uniqueVertices.size
      };
    });

    expect(geometry.edgeCount).toBe(12);
    expect(geometry.vertexCount).toBe(8);
  });

  /**
   * REQUIREMENT 4: Animation loops seamlessly
   *
   * With integer rotation speeds (sx=1, sy=1, sz=0), the first and last
   * keyframes must produce identical transforms (full revolution = identity).
   */
  test('animation first and last keyframes match for seamless loop', async ({ page }) => {
    await page.goto('/');
    const imagePath = createImageFixture(tmpDir);
    await uploadAndWaitForSvg(page, imagePath);

    const loopCheck = await page.evaluate(() => {
      const iframe = document.getElementById('previewFrame') as HTMLIFrameElement;
      const doc = iframe.contentDocument!;
      const cube = doc.querySelector('[data-shape="cube"]')!;
      const faces = cube.querySelectorAll('[data-cube-face]');
      const issues: string[] = [];

      const valuesMatch = (type: string, first: string, last: string): boolean => {
        if (first === last) return true;
        if (type === 'rotate' || type === 'skewX') {
          // Angles differing by a multiple of 360° are visually identical
          const diff = Math.abs(parseFloat(last) - parseFloat(first));
          return diff < 0.1 || Math.abs(diff % 360) < 0.1;
        }
        // For translate/scale, compare numerically with tolerance
        const firstNums = first.split(/\s+/).map(Number);
        const lastNums = last.split(/\s+/).map(Number);
        if (firstNums.length !== lastNums.length) return false;
        return firstNums.every((v, i) => Math.abs(v - lastNums[i]) < 0.01);
      };

      for (const face of faces) {
        const label = face.getAttribute('data-cube-face') ?? 'unknown';
        const anims = face.querySelectorAll('animateTransform');
        for (const anim of anims) {
          const type = anim.getAttribute('type') ?? 'unknown';
          const values = (anim.getAttribute('values') ?? '').split(';');
          if (values.length < 2) continue;
          const first = values[0].trim();
          const last = values[values.length - 1].trim();
          if (!valuesMatch(type, first, last)) {
            issues.push(`${label}/${type}: first="${first}" last="${last}"`);
          }
        }
      }

      return { issues };
    });

    expect(loopCheck.issues).toEqual([]);
  });

  /**
   * REQUIREMENT 5: All 6 faces present with valid animation
   */
  test('all 6 cube faces have animateTransform and opacity animate', async ({ page }) => {
    await page.goto('/');
    const imagePath = createImageFixture(tmpDir);
    await uploadAndWaitForSvg(page, imagePath);

    const validation = await page.evaluate(() => {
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

        const opacityAnim = face.querySelector('animate[attributeName="opacity"]');
        if (!opacityAnim) issues.push(`${label}: missing opacity animate`);

        const transforms = face.querySelectorAll('animateTransform');
        if (transforms.length !== 4) {
          issues.push(`${label}: has ${transforms.length} animateTransform (expected 4)`);
        }

        const uses = face.querySelectorAll('use');
        if (uses.length !== 1) {
          issues.push(`${label}: has ${uses.length} <use> (expected 1)`);
        }
      }

      for (const expected of expectedLabels) {
        if (!foundLabels.has(expected)) issues.push(`missing face: ${expected}`);
      }

      return { faceCount: faces.length, issues };
    });

    expect(validation.faceCount).toBe(6);
    expect(validation.issues).toEqual([]);
  });

  /**
   * REQUIREMENT 6: Rotation is always enabled (no static export)
   */
  test('generated SVG always contains animation (globalRotationEnabled=true)', async ({ page }) => {
    await page.goto('/');
    const imagePath = createImageFixture(tmpDir);
    await uploadAndWaitForSvg(page, imagePath);

    const hasAnimation = await page.evaluate(() => {
      const iframe = document.getElementById('previewFrame') as HTMLIFrameElement;
      const doc = iframe.contentDocument!;
      const cube = doc.querySelector('[data-shape="cube"]')!;

      const hasAnimateTransform = cube.querySelectorAll('animateTransform').length > 0;
      const isStaticPose = cube.getAttribute('data-cube-pose') === 'static-3face';

      return { hasAnimateTransform, isStaticPose };
    });

    expect(hasAnimation.hasAnimateTransform).toBe(true);
    expect(hasAnimation.isStaticPose).toBe(false);
  });
});
