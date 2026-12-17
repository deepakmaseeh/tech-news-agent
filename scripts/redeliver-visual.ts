/** Rebuild latest report with body_json and deliver visual cards (bot must be stopped). */
import { seedDefaults, db } from '../src/db.js';
import { generateAndStoreReport, markReportDelivered, getReportForDelivery } from '../src/report.js';
import { deliverVisualBriefing } from '../src/telegram-delivery.js';
import { Bot } from 'grammy';
import { config } from '../src/config.js';
import type { Language } from '../src/types.js';

seedDefaults();
const report = await generateAndStoreReport({
  hours: 168,
  language: 'both',
  trigger: 'visual_redeliver',
  force: true,
});
const row = getReportForDelivery(report.reportId)!;
const bot = new Bot(config.TELEGRAM_BOT_TOKEN);
const language = (['english', 'hindi', 'both'].includes(row.language) ? row.language : 'both') as Language;
const result = await deliverVisualBriefing(bot, config.TELEGRAM_ALLOWED_USER_ID, row.body_html, row.body_json, language);
markReportDelivered(report.reportId, result.parts, config.TELEGRAM_ALLOWED_USER_ID);
console.log(`[visual] report #${report.reportId} cards=${result.cards} parts=${result.parts}`);
db.close();
