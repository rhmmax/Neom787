const fs = require('node:fs');
const path = require('node:path');
const { EmbedBuilder } = require('discord.js');

const file = path.join(__dirname, '..', 'data', 'stats.json');
function read() {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { return {}; }
}
function write(data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}
function record(guildId, type, userId = null) {
  if (!guildId) return;
  const data = read();
  data[guildId] = Array.isArray(data[guildId]) ? data[guildId] : [];
  data[guildId].push({ type, userId, at: Date.now() });
  const cutoff = Date.now() - 35 * 24 * 60 * 60 * 1000;
  data[guildId] = data[guildId].filter(item => item.at >= cutoff).slice(-12000);
  write(data);
}
function periodStart(period) {
  const now = new Date();
  if (period === 'day') return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (period === 'week') return Date.now() - 7 * 24 * 60 * 60 * 1000;
  return Date.now() - 30 * 24 * 60 * 60 * 1000;
}
function build(guild, period) {
  const all = read()[guild.id] || [];
  const start = periodStart(period);
  const events = all.filter(item => item.at >= start);
  const count = type => events.filter(item => item.type === type).length;
  const activity = new Map();
  for (const item of events) {
    if (item.type !== 'message' || !item.userId) continue;
    activity.set(item.userId, (activity.get(item.userId) || 0) + 1);
  }
  const top = [...activity.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const periodLabel = { day: 'اليوم', week: 'آخر 7 أيام', month: 'آخر 30 يومًا' }[period] || 'آخر 30 يومًا';
  const embed = new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle('📊 NEXORA • إحصائيات السيرفر')
    .setDescription('الفترة: **' + periodLabel + '**')
    .addFields(
      { name: '👥 الأعضاء حاليًا', value: String(guild.memberCount), inline: true },
      { name: '💬 الرسائل', value: String(count('message')), inline: true },
      { name: '📥 انضمامات', value: String(count('join')), inline: true },
      { name: '📤 مغادرات', value: String(count('leave')), inline: true },
      { name: '🎫 تذاكر فُتحت', value: String(count('ticket_open')), inline: true },
      { name: '🔒 تذاكر أُغلقت', value: String(count('ticket_close')), inline: true },
      { name: '🔇 تايم', value: String(count('timeout')), inline: true },
      { name: '👢 طرد', value: String(count('kick')), inline: true },
      { name: '⛔ حظر', value: String(count('ban')), inline: true },
      { name: '🛡️ تنبيهات حماية', value: String(count('security')), inline: true }
    );
  const topText = top.length
    ? top.map(([id, total], i) => (i + 1) + '. <@' + id + '> — **' + total + '** رسالة').join('\n')
    : 'لا توجد رسائل مسجلة خلال هذه الفترة.';
  embed.addFields({ name: '🏆 أكثر 5 أعضاء نشاطًا', value: topText });
  embed.setFooter({ text: 'NEXORA Analytics • يتم احتساب البيانات منذ تفعيل النظام' }).setTimestamp();
  return embed;
}
module.exports = { record, build };
