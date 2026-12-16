// checks/jsErrors.js — JavaScript errors that appear with the update

/** Console noise of the images blocked by the probe, not an error of the site */
const IGNORED_CONSOLE = /Failed to load resource/i;

/**
 * Removes the origin from a message, so the same error matches before and after
 * the update although both builds are served on different ports
 * @param {string} message
 * @param {string} origin
 * @returns {string}
 */
export function normalizeMessage(message, origin) {
  return message.split(origin).join("").replace(/https?:\/\/(localhost|127\.0\.0\.1):\d+/g, "").trim();
}

/** @type {import("./index.js").Check} */
export const jsErrors = {
  id: "errors",
  label: "new JavaScript error",
  // The live site runs analytics, CDN… that a local build does not: its errors are not comparable
  liveComparable: false,

  setup(page, { origin }) {
    const errors = new Set();
    page.on("pageerror", (err) => errors.add(normalizeMessage(err.message, origin)));
    page.on("console", (msg) => {
      if (msg.type() === "error" && !IGNORED_CONSOLE.test(msg.text())) errors.add(normalizeMessage(msg.text(), origin));
    });
    return errors;
  },

  async probe(page, ctx, errors) {
    return [...errors].sort();
  },

  compare(before = [], after = []) {
    return after.filter((error) => !before.includes(error)).map((error) => ({ key: "", detail: error }));
  },
};
