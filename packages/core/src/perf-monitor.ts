export interface PerfMetrics {
  renderDurationMs: number;
  svgSizeBytes: number;
  svgElementCount: number;
  gridCols: number;
  gridRows: number;
  warnings: string[];
}

export interface PerfRenderSession {
  complete(result: { svg: string; metadata: { cols: number; rows: number } }): PerfMetrics;
}

const SVG_SIZE_WARNING_BYTES = 300 * 1024;
const RENDER_DURATION_WARNING_MS = 5000;
const MIN_FRAME_COUNT_WARNING = 24;

const countSvgElements = (svg: string): number => {
  const matches = svg.match(/<[a-z][a-z0-9]*[\s>]/gi);
  return matches ? matches.length : 0;
};

export class PerfMonitor {
  startRender(): PerfRenderSession {
    const startTime = performance.now();

    return {
      complete(result) {
        const endTime = performance.now();
        const renderDurationMs = Math.round(endTime - startTime);
        const svgSizeBytes = new Blob([result.svg]).size;
        const svgElementCount = countSvgElements(result.svg);
        const warnings: string[] = [];

        if (svgSizeBytes > SVG_SIZE_WARNING_BYTES) {
          warnings.push(`SVG size (${(svgSizeBytes / 1024).toFixed(0)}KB) exceeds ${SVG_SIZE_WARNING_BYTES / 1024}KB`);
        }
        if (renderDurationMs > RENDER_DURATION_WARNING_MS) {
          warnings.push(`Render took ${(renderDurationMs / 1000).toFixed(1)}s (> ${RENDER_DURATION_WARNING_MS / 1000}s)`);
        }

        return {
          renderDurationMs,
          svgSizeBytes,
          svgElementCount,
          gridCols: result.metadata.cols,
          gridRows: result.metadata.rows,
          warnings
        };
      }
    };
  }
}
