// utils/compare/compareImages.js
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import { COMPARE } from "../../config.js";

/** Colour filling the missing area of the smaller image: always counted as different */
const PAD_COLOR = [255, 0, 255, 255];

/**
 * Returns the pixels of an image laid on a canvas of the given size,
 * padded with PAD_COLOR
 * @param {PNG} png
 * @param {number} width
 * @param {number} height
 * @returns {Buffer}
 */
function toCanvas(png, width, height) {
  if (png.width === width && png.height === height) return png.data;

  const rowBytes = width * 4;
  const padRow = Buffer.alloc(rowBytes);
  for (let i = 0; i < rowBytes; i += 4) padRow.set(PAD_COLOR, i);

  const canvas = Buffer.alloc(rowBytes * height);
  for (let y = 0; y < height; y++) {
    padRow.copy(canvas, y * rowBytes);
    if (y < png.height) png.data.copy(canvas, y * rowBytes, y * png.width * 4, (y + 1) * png.width * 4);
  }
  return canvas;
}

/**
 * Compares two PNG screenshots. Images of different sizes (page taller or
 * shorter after the update) are compared on the largest canvas: the extra
 * area counts as different instead of being ignored.
 * @param {Buffer} beforeBuffer
 * @param {Buffer} afterBuffer
 * @param {Object} [options]
 * @param {number} [options.threshold] - Share of different pixels (%) above which there is a problem
 * @param {number} [options.pixelThreshold] - Per-pixel colour tolerance (0–1)
 * @returns {{ diffPercent: number, numDiffPixels: number, sizeChanged: boolean, hasProblem: boolean, diff: PNG }}
 */
export function compareImages(
  beforeBuffer,
  afterBuffer,
  { threshold = COMPARE.DIFF_THRESHOLD_PERCENT, pixelThreshold = COMPARE.PIXEL_THRESHOLD } = {}
) {
  const before = PNG.sync.read(beforeBuffer);
  const after = PNG.sync.read(afterBuffer);
  const width = Math.max(before.width, after.width);
  const height = Math.max(before.height, after.height);

  const diff = new PNG({ width, height });
  const numDiffPixels = pixelmatch(
    toCanvas(before, width, height),
    toCanvas(after, width, height),
    diff.data,
    width,
    height,
    { threshold: pixelThreshold }
  );
  const diffPercent = (numDiffPixels / (width * height)) * 100;

  return {
    diffPercent: Number(diffPercent.toFixed(2)),
    numDiffPixels,
    sizeChanged: before.width !== after.width || before.height !== after.height,
    hasProblem: diffPercent > threshold,
    diff,
  };
}
