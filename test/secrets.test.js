import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { safeEnv } from "../src/utils/exec.js";
import { redact } from "../src/utils/logger.js";
import { secretSuffix, siteSecret } from "../src/utils/secrets.js";

describe("secrets", () => {
  it("names the per-site secrets after the site", () => {
    assert.equal(secretSuffix({ name: "my-site" }), "MY_SITE");
    assert.equal(secretSuffix({ name: "acme" }), "ACME");
  });

  it("reads the secret of the site first, then the shared one, an empty value counting as missing", () => {
    const site = { name: "acme" };
    assert.deepEqual(siteSecret("NETLIFY_AUTH_TOKEN", site, { NETLIFY_AUTH_TOKEN: "a", NETLIFY_AUTH_TOKEN_ACME: "b" }).value, "b");
    assert.deepEqual(siteSecret("NETLIFY_AUTH_TOKEN", site, { NETLIFY_AUTH_TOKEN: "a", NETLIFY_AUTH_TOKEN_ACME: "" }).name, "NETLIFY_AUTH_TOKEN");
    assert.deepEqual(siteSecret("NETLIFY_AUTH_TOKEN", site, {}), { name: null, value: null, names: ["NETLIFY_AUTH_TOKEN_ACME", "NETLIFY_AUTH_TOKEN"] });
  });

  it("keeps the per-site secrets away from third-party code and out of the logs", () => {
    process.env.NETLIFY_AUTH_TOKEN_TESTSITE = "nfp_secret_value_123";
    process.env.MAILCHIMP_API_KEY_TESTSITE = "abcdef123456-us21";
    try {
      assert.equal(safeEnv().NETLIFY_AUTH_TOKEN_TESTSITE, undefined);
      assert.equal(safeEnv().MAILCHIMP_API_KEY_TESTSITE, undefined);
      assert.equal(redact("token nfp_secret_value_123 and key abcdef123456-us21"), "token *** and key ***");
    } finally {
      delete process.env.NETLIFY_AUTH_TOKEN_TESTSITE;
      delete process.env.MAILCHIMP_API_KEY_TESTSITE;
    }
  });
});
