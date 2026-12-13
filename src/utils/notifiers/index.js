// utils/notifiers/index.js
import { logger } from "../logger.js";
import { notifyDiscord } from "./discord.js";
import { notifySlack } from "./slack.js";

// Registry of available notifiers, each activated by its env var
const NOTIFIERS = [
  { name: "discord", envVar: "DISCORD_WEBHOOK_URL", fn: notifyDiscord },
  { name: "slack", envVar: "SLACK_WEBHOOK_URL", fn: notifySlack },
  // To add a new channel, register it here:
  // { name: "email", envVar: "SMTP_HOST", fn: notifyEmail },
];

/**
 * Sends notifications to all configured channels (a failing channel never stops the run)
 * @param {Object} params - Site result (see buildNotificationPayload)
 * @returns {Promise<void>}
 */
export async function notify(params) {
  const active = NOTIFIERS.filter((notifier) => process.env[notifier.envVar]);

  if (active.length === 0) {
    logger.info("No notifier configured, skipping notifications.");
    return;
  }

  await Promise.all(
    active.map(async (notifier) => {
      try {
        await notifier.fn(params);
        logger.success(`Notification sent via ${notifier.name}`);
      } catch (err) {
        logger.error(`Failed to send notification via ${notifier.name}: ${err.message}`);
      }
    })
  );
}
