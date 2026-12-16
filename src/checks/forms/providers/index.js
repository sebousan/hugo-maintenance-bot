// checks/forms/providers/index.js — services the forms post to (Netlify Forms, Brevo, Mailchimp…).
//
// To add a provider: create a file in this folder that exports an object following the
// `FormProvider` contract below, then add it to PROVIDERS. To remove one: take it out of
// PROVIDERS (and delete its file). A form that no provider matches is checked as "other":
// its external endpoint must answer, an endpoint of the site is not called.
import { brevo } from "./brevo.js";
import { mailchimp } from "./mailchimp.js";
import { netlify } from "./netlify.js";

/**
 * @typedef {Object} FormProvider
 * @property {string} id
 * @property {string} name - In the report
 * @property {boolean} checkEndpoint - Send a HEAD request to the action (external endpoints only)
 * @property {(form: Object, ctx: { pageUrl: string }) => boolean} match - Whether the form posts to this provider
 * @property {(form: Object, ctx: { pageUrl: string }) => string[]} [requirements] - What the form lacks for this provider (alerts)
 * @property {(forms: Object[], site: Object, options?: Object) => Promise<Array<{ form: Object, ok: boolean|null, text: string }>>} [audit] -
 *   Extra checks on all the forms of this provider, never sending anything (ok: false raises an alert)
 */

/** @type {ReadonlyArray<FormProvider>} First match wins */
export const PROVIDERS = Object.freeze([netlify, brevo, mailchimp]);
