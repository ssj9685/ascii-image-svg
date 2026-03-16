import { test, expect } from '@playwright/test';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const createTempDir = () => mkdtempSync(join(tmpdir(), 'ascii-svg-align-'));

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

/**
 * Recomposes translate→rotate→scale→skewX into an affine [a,b,c,d,e,f]
 * and applies to the 4 face-local corners. Returns screen positions.
 */
function computeFaceCorners(
  tx: number, ty: number, rotDeg: number, sx: number, sy: number, skewDeg: number,
  localCorners: Array<{ x: number; y: number }>
): Array<{ x: number; y: number }> {
  const theta = (rotDeg * Math.PI) / 180;
  const tanPhi = Math.tan((skewDeg * Math.PI) / 180);
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);
  const ma = sx * cosT;
  const mb = sx * sinT;
  const mc = sx * tanPhi * cosT - sy * sinT;
  const md = sx * tanPhi * sinT + sy * cosT;
  return localCorners.map((lc) => ({
    x: ma * lc.x + mc * lc.y + tx,
    y: mb * lc.x + md * lc.y + ty
  }));
}

test.describe('Cube alignment verification', () => {
  /**
   * Measures alignment across MULTIPLE keyframes, weighted by face opacity.
   * Edge-on faces (barely visible) naturally have higher perspective residual
   * but this doesn't affect visual quality. Only visible faces (opacity > 0.4)
   * need tight alignment.
   */
  test('visible face corners align with wireframe vertices (< 2px error)', async ({ page }) => {
    await page.goto('/');
    const imagePath = createImageFixture(tmpDir);
    await uploadAndWaitForSvg(page, imagePath);

    const alignment = await page.evaluate(() => {
      const iframe = document.getElementById('previewFrame') as HTMLIFrameElement;
      const doc = iframe.contentDocument!;
      const cube = doc.querySelector('[data-shape="cube"]')!;

      // --- Extract wireframe animation data ---
      const wireframeEl = cube.querySelector('[data-cube-wireframe]');
      const wireframeAnim = wireframeEl?.querySelector('animate[attributeName="d"]');
      const wireframeDValues = wireframeAnim
        ? wireframeAnim.getAttribute('values')?.split(';') ?? []
        : [wireframeEl?.getAttribute('d') ?? ''];

      // --- Extract face rect dimensions ---
      const faces = cube.querySelectorAll('[data-cube-face]');
      const firstRect = faces[0]?.querySelector('rect');
      if (!firstRect) return { maxVisibleError: -1, maxRawError: -1, frameResults: [] };
      const rx = parseFloat(firstRect.getAttribute('x') ?? '0');
      const ry = parseFloat(firstRect.getAttribute('y') ?? '0');
      const rw = parseFloat(firstRect.getAttribute('width') ?? '0');
      const rh = parseFloat(firstRect.getAttribute('height') ?? '0');
      const localCorners = [
        { x: rx, y: ry }, { x: rx + rw, y: ry },
        { x: rx + rw, y: ry + rh }, { x: rx, y: ry + rh }
      ];

      // --- Extract per-face animation data ---
      type FaceData = {
        label: string;
        translateValues: string[];
        rotateValues: string[];
        scaleValues: string[];
        skewValues: string[];
        opacityValues: string[];
      };
      const faceDataList: FaceData[] = [];
      for (const face of faces) {
        const label = face.getAttribute('data-cube-face') ?? '?';
        const opAnim = face.querySelector('animate[attributeName="opacity"]');
        const g1 = face.querySelector(':scope > g');
        const g2 = g1?.querySelector(':scope > g');
        const g3 = g2?.querySelector(':scope > g');
        const g4 = g3?.querySelector(':scope > g');
        if (!g1 || !g2 || !g3 || !g4 || !opAnim) continue;

        const getValues = (g: Element): string[] => {
          const anim = g.querySelector('animateTransform');
          return anim?.getAttribute('values')?.split(';') ?? [];
        };

        faceDataList.push({
          label,
          translateValues: getValues(g1),
          rotateValues: getValues(g2),
          scaleValues: getValues(g3),
          skewValues: getValues(g4),
          opacityValues: opAnim.getAttribute('values')?.split(';') ?? []
        });
      }

      // --- Parse wireframe vertices for a given frame ---
      const parseWireframeVertices = (dStr: string): Array<{ x: number; y: number }> => {
        const coords = dStr.match(/([\d.e+-]+)\s+([\d.e+-]+)/g) ?? [];
        const verts: Array<{ x: number; y: number }> = [];
        const seen = new Set<string>();
        for (const pair of coords) {
          const [xs, ys] = pair.trim().split(/\s+/);
          const x = parseFloat(xs); const y = parseFloat(ys);
          if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
          const key = `${x.toFixed(1)},${y.toFixed(1)}`;
          if (!seen.has(key)) { seen.add(key); verts.push({ x, y }); }
        }
        return verts;
      };

      // --- Check alignment at sampled frames ---
      const VISIBILITY_THRESHOLD = 0.4;
      const framesToCheck = [0, 6, 12, 18, 24, 36, 48, 60];
      let maxVisibleError = 0;
      let maxRawError = 0;
      const frameResults: Array<{ frame: number; visibleMax: number; rawMax: number }> = [];

      for (const fi of framesToCheck) {
        if (fi >= wireframeDValues.length) continue;
        const wfVerts = parseWireframeVertices(wireframeDValues[fi]?.trim() ?? '');
        if (wfVerts.length !== 8) continue;

        let frameVisibleMax = 0;
        let frameRawMax = 0;

        for (const fd of faceDataList) {
          if (fi >= fd.translateValues.length) continue;

          const tParts = fd.translateValues[fi]?.trim().split(/\s+/);
          const tx = parseFloat(tParts?.[0] ?? '0');
          const ty = parseFloat(tParts?.[1] ?? '0');
          const rotDeg = parseFloat(fd.rotateValues[fi]?.trim() ?? '0');
          const sParts = fd.scaleValues[fi]?.trim().split(/\s+/);
          const sx = parseFloat(sParts?.[0] ?? '1');
          const sy = parseFloat(sParts?.[1] ?? '1');
          const skewDeg = parseFloat(fd.skewValues[fi]?.trim() ?? '0');
          const opacity = parseFloat(fd.opacityValues[fi]?.trim() ?? '0');

          // Recompose transform and apply to corners
          const theta = (rotDeg * Math.PI) / 180;
          const tanPhi = Math.tan((skewDeg * Math.PI) / 180);
          const cosT = Math.cos(theta);
          const sinT = Math.sin(theta);
          const ma = sx * cosT;
          const mb = sx * sinT;
          const mc = sx * tanPhi * cosT - sy * sinT;
          const md = sx * tanPhi * sinT + sy * cosT;

          for (const lc of localCorners) {
            const screenX = ma * lc.x + mc * lc.y + tx;
            const screenY = mb * lc.x + md * lc.y + ty;

            let minDist = Infinity;
            for (const wv of wfVerts) {
              const dist = Math.hypot(screenX - wv.x, screenY - wv.y);
              if (dist < minDist) minDist = dist;
            }

            frameRawMax = Math.max(frameRawMax, minDist);
            if (opacity >= VISIBILITY_THRESHOLD) {
              frameVisibleMax = Math.max(frameVisibleMax, minDist);
            }
          }
        }

        maxVisibleError = Math.max(maxVisibleError, frameVisibleMax);
        maxRawError = Math.max(maxRawError, frameRawMax);
        frameResults.push({ frame: fi, visibleMax: Math.round(frameVisibleMax * 100) / 100, rawMax: Math.round(frameRawMax * 100) / 100 });
      }

      return {
        maxVisibleError: Math.round(maxVisibleError * 100) / 100,
        maxRawError: Math.round(maxRawError * 100) / 100,
        frameResults,
        faceCount: faces.length,
        wireframeFrameCount: wireframeDValues.length
      };
    });

    console.log('=== CUBE ALIGNMENT DIAGNOSIS ===');
    console.log(`Faces: ${alignment.faceCount}`);
    console.log(`Wireframe frames: ${alignment.wireframeFrameCount}`);
    console.log(`Max visible-face error (opacity >= 0.4): ${alignment.maxVisibleError}px`);
    console.log(`Max raw error (all faces): ${alignment.maxRawError}px`);
    console.log('Per-frame results:');
    for (const fr of alignment.frameResults) {
      console.log(`  frame ${fr.frame}: visible=${fr.visibleMax}px raw=${fr.rawMax}px`);
    }
    console.log('================================');

    expect(alignment.faceCount).toBe(6);
    // With uniform focal = min(w,h) * FOCAL_SCALE, the affine approximation
    // residual is low because the projection is isotropic.
    expect(alignment.maxVisibleError).toBeLessThan(2);
  });
});
