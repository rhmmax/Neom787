const fs = require('node:fs');
const path = require('node:path');
const { Events, PermissionFlagsBits } = require('discord.js');

const settingsFile = path.join(__dirname, '..', 'data', 'islamic-settings.json');
const TIME_ZONE = 'Asia/Riyadh';
const SCHEDULE = ['06:00', '17:00', '21:00'];

function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsFile, 'utf8')); }
  catch { return {}; }
}
function writeSettings(data) {
  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  fs.writeFileSync(settingsFile, JSON.stringify(data, null, 2));
}
function riyadhClock(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(date);
  const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
  return { date: p.year + '-' + p.month + '-' + p.day, time: p.hour + ':' + p.minute };
}

const messages = {
  morning: [
    '🌅 **ذكر الصباح**\nسُبْحَانَ اللَّهِ، وَالْحَمْدُ لِلَّهِ، وَلَا إِلَهَ إِلَّا اللَّهُ، وَاللَّهُ أَكْبَرُ.\n\nنسأل الله أن يجعل يومكم عامرًا بذكره.',
    '🌅 **ذكر الصباح**\nأَسْتَغْفِرُ اللَّهَ وَأَتُوبُ إِلَيْهِ.\n\nاللهم اجعل هذا اليوم خيرًا وبركة.'
  ],
  evening: [
    '🌙 **ذكر المساء**\nسُبْحَانَ اللَّهِ، وَالْحَمْدُ لِلَّهِ، وَلَا إِلَهَ إِلَّا اللَّهُ، وَاللَّهُ أَكْبَرُ.\n\nاختموا يومكم بذكر الله.',
    '🌙 **ذكر المساء**\nأَسْتَغْفِرُ اللَّهَ وَأَتُوبُ إِلَيْهِ.\n\nنسأل الله لكم ليلة طيبة.'
  ]
};
const verses = [
  '📖 **آية من القرآن الكريم**\n﴿فَإِنَّ مَعَ الْعُسْرِ يُسْرًا ۝ إِنَّ مَعَ الْعُسْرِ يُسْرًا﴾\n**سورة الشرح: ٥–٦**',
  '📖 **آية من القرآن الكريم**\n﴿وَهُوَ مَعَكُمْ أَيْنَ مَا كُنْتُمْ ۚ وَاللَّهُ بِمَا تَعْمَلُونَ بَصِيرٌ﴾\n**سورة الحديد: ٤**'
];

function contentFor(time, date) {
  const day = Math.floor(Date.parse(date + 'T00:00:00Z') / 86400000);
  if (time === '06:00') return messages.morning[day % messages.morning.length];
  if (time === '17:00') return verses[day % verses.length];
  return messages.evening[day % messages.evening.length];
}

async function tick(client) {
  const now = riyadhClock();
  if (!SCHEDULE.includes(now.time)) return;
  const data = readSettings();
  let changed = false;
  for (const guild of client.guilds.cache.values()) {
    const config = data[guild.id];
    if (!config || !config.enabled || !config.channelId) continue;
    const key = now.date + ':' + now.time;
    if (config.lastSent === key) continue;
    const channel = await guild.channels.fetch(config.channelId).catch(() => null);
    if (!channel || !channel.isTextBased() ||
        !channel.permissionsFor(guild.members.me)?.has(PermissionFlagsBits.SendMessages)) continue;
    try {
      await channel.send({ content: contentFor(now.time, now.date), allowedMentions: { parse: [] } });
      config.lastSent = key;
      changed = true;
    } catch (error) {
      console.error('NEXORA Islamic reminder delivery failed:', error);
    }
  }
  if (changed) writeSettings(data);
}

function start(client) {
  if (client.__nexoraIslamicStarted) return;
  client.__nexoraIslamicStarted = true;
  setInterval(() => tick(client).catch(error => console.error('NEXORA Islamic scheduler failed:', error)), 30_000);

  client.on(Events.InteractionCreate, async interaction => {
    if (!interaction.isChatInputCommand() || interaction.commandName !== 'islamic') return;
    const action = interaction.options.getSubcommand();
    const data = readSettings();
    const config = data[interaction.guildId] || {};

    if (action === 'status') {
      return interaction.reply({
        content: '🌙 **نظام النشر الإسلامي**\nالحالة: **' +
          (config.enabled && config.channelId ? 'مُفعّل' : 'غير مفعّل') +
          '**\nالقناة: ' + (config.channelId ? '<#' + config.channelId + '>' : 'لم يتم تحديدها') +
          '\nالمواعيد بتوقيت السعودية: **' + SCHEDULE.join('، ') + '**',
        ephemeral: true
      });
    }

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: 'تحتاج صلاحية إدارة السيرفر لتغيير إعدادات النشر.', ephemeral: true });
    }

    if (action === 'setup') {
      const channel = interaction.options.getChannel('channel', true);
      const me = await interaction.guild.members.fetchMe();
      const perms = channel.permissionsFor(me);
      if (!perms?.has(PermissionFlagsBits.ViewChannel) || !perms?.has(PermissionFlagsBits.SendMessages)) {
        return interaction.reply({ content: 'البوت يحتاج صلاحيتَي عرض القناة وإرسال الرسائل فيها.', ephemeral: true });
      }
      data[interaction.guildId] = { ...config, channelId: channel.id, enabled: true, lastSent: config.lastSent || null };
      writeSettings(data);
      return interaction.reply({
        content: '✅ تم إعداد النشر التلقائي في ' + channel +
          '.\nالمواعيد بتوقيت السعودية: **' + SCHEDULE.join('، ') + '**',
        ephemeral: true
      });
    }

    if (action === 'enable') {
      if (!config.channelId) return interaction.reply({ content: 'حدد قناة أولًا باستخدام /islamic setup.', ephemeral: true });
      data[interaction.guildId] = { ...config, enabled: true };
      writeSettings(data);
      return interaction.reply({ content: '✅ تم تشغيل النشر التلقائي.', ephemeral: true });
    }

    if (action === 'disable') {
      data[interaction.guildId] = { ...config, enabled: false };
      writeSettings(data);
      return interaction.reply({ content: '⏸️ تم إيقاف النشر التلقائي.', ephemeral: true });
    }
  });
}

module.exports = { start };
