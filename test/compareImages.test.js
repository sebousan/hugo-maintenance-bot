import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PNG } from "pngjs";
import { compareImages } from "../src/utils/compare/compareImages.js";

/** Plain white PNG, optionally with a black rectangle */
function png(width, height, box = null) {
  const image = new PNG({ width, height });
  image.data.fill(255);
  if (box) {
    for (let y = box.y; y < box.y + box.h; y++) {
      for (let x = box.x; x < box.x + box.w; x++) image.data.set([0, 0, 0, 255], (y * width + x) * 4);
    }
  }
  return PNG.sync.write(image);
}

describe("compareImages", () => {
  it("finds no difference between identical images", () => {
    const result = compareImages(png(100, 100), png(100, 100));
    assert.equal(result.numDiffPixels, 0);
    assert.equal(result.hasProblem, false);
  });

  it("flags differences above the threshold", () => {
    const result = compareImages(png(100, 100), png(100, 100, { x: 0, y: 0, w: 20, h: 20 }));
    assert.equal(result.diffPercent, 4);
    assert.equal(result.hasProblem, true);
  });

  it("counts the extra area when the page height changed (it used to be skipped)", () => {
    const result = compareImages(png(100, 100), png(100, 120));
    assert.equal(result.sizeChanged, true);
    assert.equal(result.numDiffPixels, 100 * 20);
    assert.equal(result.hasProblem, true);
  });
});
