import { expect, test } from '@playwright/test';

const SAMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">
  <g transform="matrix(1 0 0 1 0 0)">
    <animate attributeName="transform" values="matrix(1 0 0 1 0 0);matrix(0 1 -1 0 10 20);matrix(1 0 0 1 0 0)" />
    <path d="M 0 0 L 1 1">
      <animate attributeName="d" values="M 0 0 L 1 1;M 2 2 L 3 3;M 0 0 L 1 1" />
    </path>
  </g>
</svg>`;

const MATRIX_TRANSFORM_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">
  <g transform="matrix(1 0 0 1 0 0)">
    <animateTransform attributeName="transform" type="matrix" values="1 0 0 1 0 0;0 1 -1 0 10 20;1 0 0 1 0 0" />
  </g>
</svg>`;

const DECOMPOSED_TRANSFORM_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">
  <g transform="translate(0 0)">
    <animateTransform attributeName="transform" type="translate" values="0 0;10 20;0 0" />
    <g transform="rotate(0)">
      <animateTransform attributeName="transform" type="rotate" values="0;30;0" />
      <g transform="scale(1 1)">
        <animateTransform attributeName="transform" type="scale" values="1 1;1.2 0.8;1 1" />
        <g transform="rotate(0)">
          <animateTransform attributeName="transform" type="rotate" values="0;15;0" />
          <rect x="0" y="0" width="10" height="10" />
        </g>
      </g>
    </g>
  </g>
</svg>`;

const OPACITY_ANIMATED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">
  <g opacity="0.1">
    <animate attributeName="opacity" values="0.1;0.7;0.1" />
    <rect x="0" y="0" width="10" height="10" />
  </g>
</svg>`;

const FRAME_GROUP_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">
  <g data-cube-frame="0" opacity="1">
    <animate attributeName="opacity" values="1;0;0;1" />
    <rect x="0" y="0" width="2" height="2" />
  </g>
  <g data-cube-frame="1" opacity="0">
    <animate attributeName="opacity" values="0;1;0;0" />
    <rect x="3" y="0" width="2" height="2" />
  </g>
  <g data-cube-frame="2" opacity="0">
    <animate attributeName="opacity" values="0;0;1;0" />
    <rect x="6" y="0" width="2" height="2" />
  </g>
</svg>`;

test.describe('gif-export utilities', () => {
  test('extractAnimatedSeries strips duplicated closing frame', async ({ page }) => {
    await page.goto('/');
    const result = await page.evaluate(async (svg) => {
      const mod = await import('/src/gif-export.ts');
      return mod.extractAnimatedSeries(svg);
    }, SAMPLE_SVG);

    expect(result.frameCount).toBe(2);
    expect(result.transformSeries.length).toBe(1);
    expect(result.transformSeries[0]?.length).toBe(3);
    expect(result.dSeries.length).toBe(1);
    expect(result.dSeries[0]?.length).toBe(3);
  });

  test('extractAnimatedSeries supports animateTransform matrix series', async ({ page }) => {
    await page.goto('/');
    const result = await page.evaluate(async (svg) => {
      const mod = await import('/src/gif-export.ts');
      return mod.extractAnimatedSeries(svg);
    }, MATRIX_TRANSFORM_SVG);

    expect(result.frameCount).toBe(2);
    expect(result.transformSeries.length).toBe(1);
    expect(result.transformSeries[0]?.[1]).toBe('0 1 -1 0 10 20');
    expect(result.dSeries.length).toBe(0);
  });

  test('extractAnimatedSeries supports decomposed animateTransform series', async ({ page }) => {
    await page.goto('/');
    const result = await page.evaluate(async (svg) => {
      const mod = await import('/src/gif-export.ts');
      return mod.extractAnimatedSeries(svg);
    }, DECOMPOSED_TRANSFORM_SVG);

    expect(result.frameCount).toBe(2);
    expect(result.transformSeries.length).toBe(4);
    expect(result.dSeries.length).toBe(0);
    expect(result.opacitySeries.length).toBe(0);
  });

  test('extractAnimatedSeries includes opacity series in frame count', async ({ page }) => {
    await page.goto('/');
    const result = await page.evaluate(async (svg) => {
      const mod = await import('/src/gif-export.ts');
      return mod.extractAnimatedSeries(svg);
    }, OPACITY_ANIMATED_SVG);

    expect(result.frameCount).toBe(2);
    expect(result.transformSeries.length).toBe(0);
    expect(result.dSeries.length).toBe(0);
    expect(result.opacitySeries.length).toBe(1);
  });

  test('extractAnimatedSeries reads frame-group one-hot opacity animation', async ({ page }) => {
    await page.goto('/');
    const result = await page.evaluate(async (svg) => {
      const mod = await import('/src/gif-export.ts');
      return mod.extractAnimatedSeries(svg);
    }, FRAME_GROUP_SVG);

    expect(result.frameCount).toBe(3);
    expect(result.transformSeries.length).toBe(0);
    expect(result.dSeries.length).toBe(0);
    expect(result.opacitySeries.length).toBe(3);
  });

  test('materializeFrameSvg writes frame attributes and removes animate nodes', async ({ page }) => {
    await page.goto('/');
    const frameSvg = await page.evaluate(async (svg) => {
      const mod = await import('/src/gif-export.ts');
      return mod.materializeFrameSvg(svg, 1);
    }, SAMPLE_SVG);

    expect(frameSvg.includes('<animate')).toBeFalsy();
    expect(frameSvg).toContain('transform="matrix(0 1 -1 0 10 20)"');
    expect(frameSvg).toContain('d="M 2 2 L 3 3"');
  });

  test('materializeFrameSvg supports animateTransform matrix nodes', async ({ page }) => {
    await page.goto('/');
    const frameSvg = await page.evaluate(async (svg) => {
      const mod = await import('/src/gif-export.ts');
      return mod.materializeFrameSvg(svg, 1);
    }, MATRIX_TRANSFORM_SVG);

    expect(frameSvg.includes('<animate')).toBeFalsy();
    expect(frameSvg).toContain('transform="matrix(0 1 -1 0 10 20)"');
  });

  test('materializeFrameSvg writes decomposed transform nodes per frame', async ({ page }) => {
    await page.goto('/');
    const frameSvg = await page.evaluate(async (svg) => {
      const mod = await import('/src/gif-export.ts');
      return mod.materializeFrameSvg(svg, 1);
    }, DECOMPOSED_TRANSFORM_SVG);

    expect(frameSvg.includes('<animate')).toBeFalsy();
    expect(frameSvg).toContain('transform="translate(10 20)"');
    expect(frameSvg).toContain('transform="rotate(30)"');
    expect(frameSvg).toContain('transform="rotate(15)"');
    expect(frameSvg).toContain('transform="scale(1.2 0.8)"');
  });

  test('materializeFrameSvg writes opacity per frame', async ({ page }) => {
    await page.goto('/');
    const frameSvg = await page.evaluate(async (svg) => {
      const mod = await import('/src/gif-export.ts');
      return mod.materializeFrameSvg(svg, 1);
    }, OPACITY_ANIMATED_SVG);

    expect(frameSvg.includes('<animate')).toBeFalsy();
    expect(frameSvg).toContain('opacity="0.7"');
  });

  test('materializeFrameSvg activates only matching frame-group opacity', async ({ page }) => {
    await page.goto('/');
    const frameSvg = await page.evaluate(async (svg) => {
      const mod = await import('/src/gif-export.ts');
      return mod.materializeFrameSvg(svg, 2);
    }, FRAME_GROUP_SVG);

    expect(frameSvg.includes('<animate')).toBeFalsy();
    const opacities = Array.from(frameSvg.matchAll(/data-cube-frame="(\d+)"[^>]*opacity="([^"]+)"/g)).map((match) => ({
      frame: Number(match[1]),
      opacity: Number(match[2])
    }));
    expect(opacities.length).toBe(3);
    expect(opacities.find((entry) => entry.frame === 0)?.opacity).toBe(0);
    expect(opacities.find((entry) => entry.frame === 1)?.opacity).toBe(0);
    expect(opacities.find((entry) => entry.frame === 2)?.opacity).toBe(1);
  });

  test('buildReadmeSnippet returns default markdown', async ({ page }) => {
    await page.goto('/');
    const snippet = await page.evaluate(async () => {
      const mod = await import('/src/gif-export.ts');
      return mod.buildReadmeSnippet();
    });

    expect(snippet).toBe('![ASCII Cube](./portrait-ascii.gif)');
  });
});
