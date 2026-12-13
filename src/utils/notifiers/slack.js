// utils/notifiers/slack.js
import { postJson } from "./http.js";
import { buildNotificationPayload } from "./message.js";

/** Escapes the characters Slack interprets in mrkdwn text */
const escapeMrkdwn = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/**
 * Sends a notification to a Slack channel via incoming webhook
 * @param {Object} params - Notification parameters (see buildNotificationPayload)
 * @returns {Promise<void>}
 */
export async function notifySlack(params) {
  const webhookUrl = process.env.SLACK_WEBHOOK_URL;
  if (!webhookUrl) return;

  const { title, fields } = buildNotificationPayload(params);

  await postJson(webhookUrl, {
    text: title, // fallback for notifications
    blocks: [
      { type: "header", text: { type: "plain_text", text: title, emoji: true } },
      { type: "divider" },
      ...fields.map((field) => ({
        type: "section",
        text: { type: "mrkdwn", text: `*${escapeMrkdwn(field.name)}*\n${escapeMrkdwn(field.value)}` },
      })),
    ],
  });
}
