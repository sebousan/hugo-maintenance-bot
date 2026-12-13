// utils/notifiers/discord.js
import { postJson } from "./http.js";
import { buildNotificationPayload } from "./message.js";

/**
 * Sends a notification to a Discord channel via webhook
 * @param {Object} params - Notification parameters (see buildNotificationPayload)
 * @returns {Promise<void>}
 */
export async function notifyDiscord(params) {
  const webhookUrl = process.env.DISCORD_WEBHOOK_URL;
  if (!webhookUrl) return;

  const { title, isFail, fields } = buildNotificationPayload(params);

  await postJson(webhookUrl, {
    embeds: [
      {
        title,
        color: isFail ? 0xe74c3c : 0x2ecc71, // red / green
        fields: fields.map((field) => ({ ...field, inline: false })),
        footer: { text: "hugo-maintenance-bot" },
        timestamp: new Date().toISOString(),
      },
    ],
  });
}
