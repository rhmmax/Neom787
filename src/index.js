require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const {
  Client, GatewayIntentBits, Events, EmbedBuilder, PermissionFlagsBits, AuditLogEvent,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, AttachmentBuilder
} = require('discord.js');
const { joinVoiceChannel, getVoiceConnection, entersState, VoiceConnectionStatus } = require('@discordjs/voice');
const stats = require('./stats');

const guildSettingsFile = path.join(__dirname, '..', 'data', 'guild-settings.json');
function readGuildSettings() {
  try { return JSON.parse(fs.readFileSync(guildSettingsFile, 'utf8')); }
  catch { return {}; }
}
function writeGuildSettings(data) {
  fs.mkdirSync(path.dirname(guildSettingsFile), { recursive: true });
  fs.writeFileSync(guildSettingsFile, JSON.stringify(data, null, 2));
}
async function sendGuildLog(guild, content, files = []) {
  const settings = readGuildSettings();
  const channelId = settings[guild.id]?.logChannelId;
  if (!channelId) return;
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased()) return;
  await channel.send({ content, files, allowedMentions: { parse: [] } }).catch(error => console.error('NEXORA log delivery failed:', error));
}

if (!process.env.DISCORD_TOKEN) {
  throw new Error('Missing DISCORD_TOKEN environment variable.');
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildModeration, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildVoiceStates]
});



// Anti-spam protection settings are saved between restarts.
const protectionFile = path.join(__dirname, '..', 'data', 'protection.json');
const spamWindows = new Map();
function readProtectionSettings() {
  try { return JSON.parse(fs.readFileSync(protectionFile, 'utf8')); }
  catch { return {}; }
}
function writeProtectionSettings(settings) {
  fs.mkdirSync(path.dirname(protectionFile), { recursive: true });
  fs.writeFileSync(protectionFile, JSON.stringify(settings, null, 2));
}

client.on(Events.MessageCreate, async message => {
  if (!message.guild || message.author.bot || !message.member) return;
  stats.record(message.guild.id, 'message', message.author.id);
  if (message.member.permissions.has(PermissionFlagsBits.ManageMessages)) return;

  const settings = readProtectionSettings();
  if (settings[message.guild.id]?.enabled === false) return;

  const now = Date.now();
  const key = `${message.guild.id}:${message.author.id}`;
  const previous = spamWindows.get(key) || { times: [], fingerprints: [], links: [], mentions: [] };

  previous.times = previous.times.filter(t => now - t < 7000);
  previous.fingerprints = previous.fingerprints.filter(x => now - x.time < 15000);
  previous.links = previous.links.filter(x => now - x.time < 30000);
  previous.mentions = previous.mentions.filter(x => now - x.time < 10000);

  const text = message.content || '';
  const fingerprint = text.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 500);
  const urlMatches = text.match(/https?:\/\/\S+|www\.\S+/gi) || [];
  const mentionCount = message.mentions.users.size + message.mentions.roles.size + (message.mentions.everyone ? 5 : 0);

  previous.times.push(now);
  if (fingerprint.length > 0) previous.fingerprints.push({ value: fingerprint, time: now });
  for (const url of urlMatches) previous.links.push({ value: url.toLowerCase(), time: now });
  if (mentionCount > 0) previous.mentions.push({ count: mentionCount, time: now });

  const duplicateCount = fingerprint
    ? previous.fingerprints.filter(x => x.value === fingerprint).length
    : 0;
  const repeatedLinkCount = urlMatches.length
    ? previous.links.filter(x => urlMatches.some(url => url.toLowerCase() === x.value)).length
    : 0;
  const totalMentions = previous.mentions.reduce((sum, item) => sum + item.count, 0);

  let reason = null;
  if (previous.times.length >= 6) reason = 'إرسال رسائل كثيرة خلال فترة قصيرة';
  else if (duplicateCount >= 3) reason = 'تكرار الرسالة نفسها';
  else if (totalMentions >= 8 || message.mentions.everyone) reason = 'الإفراط في المنشنات';
  else if (repeatedLinkCount >= 4) reason = 'تكرار إرسال الروابط';

  spamWindows.set(key, previous);
  if (!reason || !message.member.moderatable || message.member.isCommunicationDisabled()) return;

  try {
    const strikes = (settings[message.guild.id]?.strikes || {});
    const current = strikes[message.author.id] || { count: 0, lastAt: 0 };
    const strikeCount = now - current.lastAt > 24 * 60 * 60 * 1000 ? 1 : current.count + 1;
    const durations = [60 * 1000, 5 * 60 * 1000, 15 * 60 * 1000];
    const duration = durations[Math.min(strikeCount - 1, durations.length - 1)];

    if (message.deletable) await message.delete().catch(() => null);
    await message.member.timeout(duration, `NEXORA Anti-Spam: ${reason}`);
    stats.record(message.guild.id, 'timeout', message.author.id);

    settings[message.guild.id] = settings[message.guild.id] || {};
    settings[message.guild.id].strikes = settings[message.guild.id].strikes || {};
    settings[message.guild.id].strikes[message.author.id] = { count: strikeCount, lastAt: now };
    writeProtectionSettings(settings);

    const durationLabel = strikeCount === 1 ? 'دقيقة' : strikeCount === 2 ? '5 دقائق' : '15 دقيقة';
    await message.channel.send({
      content: `🔇 <@${message.author.id}> تم تطبيق تايم لمدة **${durationLabel}** بسبب: **${reason}**. المخالفة رقم **${strikeCount}**.`,
      allowedMentions: { users: [message.author.id] }
    }).catch(() => null);
  } catch (error) {
    console.error('Anti-spam action failed:', error);
  } finally {
    spamWindows.delete(key);
  }
});


// NEXORA Security: anti-raid alerts and anti-nuke response.
// Requires View Audit Log + Moderate Members bot permissions.
const securityWindows = new Map();
const raidJoins = new Map();

async function securityNotice(guild, content) {
  const channel = guild.systemChannel;
  if (!channel || !channel.isTextBased()) return;
  await channel.send({ content, allowedMentions: { parse: [] } }).catch(() => null);
}

client.on(Events.GuildMemberAdd, async member => {
  stats.record(member.guild.id, 'join', member.id);
  const settings = readProtectionSettings();
  if (settings[member.guild.id]?.enabled === false) return;

  const now = Date.now();
  const joins = (raidJoins.get(member.guild.id) || []).filter(t => now - t < 10000);
  joins.push(now);
  raidJoins.set(member.guild.id, joins);

  if (joins.length === 8) {
    await securityNotice(member.guild, '🚨 **NEXORA Security:** رصدنا دخول 8 أعضاء خلال 10 ثوانٍ. يرجى مراجعة قائمة الأعضاء وسجل التدقيق.');
  }
});

client.on(Events.GuildAuditLogEntryCreate, async auditLog => {
  try {
    const guild = auditLog.guild;
    if (!guild) return;
    const settings = readProtectionSettings();
    if (settings[guild.id]?.enabled === false) return;

    const watchedActions = new Set([
      AuditLogEvent.ChannelDelete,
      AuditLogEvent.RoleDelete,
      AuditLogEvent.WebhookCreate,
      AuditLogEvent.MemberBanAdd
    ]);
    if (!watchedActions.has(auditLog.action)) return;

    const executorId = auditLog.executorId;
    if (!executorId || executorId === client.user.id || executorId === guild.ownerId) return;

    const now = Date.now();
    const key = `${guild.id}:${executorId}`;
    const recent = (securityWindows.get(key) || []).filter(t => now - t < 10000);
    recent.push(now);
    securityWindows.set(key, recent);

    if (recent.length < 3) return;
    securityWindows.delete(key);
    stats.record(guild.id, 'security', executorId);

    const executor = await guild.members.fetch(executorId).catch(() => null);
    if (!executor || !executor.moderatable) {
      await securityNotice(guild, `⚠️ **NEXORA Security:** تم رصد 3 إجراءات إدارية خطرة خلال 10 ثوانٍ بواسطة <@${executorId}>، لكن تعذر تطبيق التايم تلقائيًا. راجع سجل التدقيق فورًا.`);
      return;
    }

    await executor.timeout(10 * 60 * 1000, 'NEXORA Anti-Nuke: multiple destructive audit-log actions');
    await securityNotice(guild, `🛡️ **NEXORA Security:** تم إيقاف <@${executorId}> مؤقتًا لمدة 10 دقائق بعد رصد 3 إجراءات إدارية خطرة خلال 10 ثوانٍ. راجع سجل التدقيق.`);
  } catch (error) {
    console.error('NEXORA Security audit handler failed:', error);
  }
});

// Temporary voice rooms with private owner/admin control panels.
const voiceDataFile = path.join(__dirname, '..', 'data', 'voice-rooms.json');
function readVoiceData() {
  try { return JSON.parse(fs.readFileSync(voiceDataFile, 'utf8')); }
  catch { return { setups: {}, rooms: {} }; }
}
function writeVoiceData(data) {
  fs.mkdirSync(path.dirname(voiceDataFile), { recursive: true });
  fs.writeFileSync(voiceDataFile, JSON.stringify(data, null, 2));
}
function voicePanel(voiceId) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`nexora_voice:lock:${voiceId}`).setLabel('قفل الدخول').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`nexora_voice:unlock:${voiceId}`).setLabel('فتح الدخول').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`nexora_voice:hide:${voiceId}`).setLabel('إخفاء الروم').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`nexora_voice:show:${voiceId}`).setLabel('إظهار الروم').setStyle(ButtonStyle.Secondary)
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`nexora_voice:limit:${voiceId}`).setLabel('تغيير الحد (5/بدون حد)').setStyle(ButtonStyle.Primary)
    )
  ];
}
async function createTemporaryVoiceRoom(member) {
  const data = readVoiceData();
  const setup = data.setups[member.guild.id];
  if (!setup) return;
  const room = await member.guild.channels.create({
    name: `🔊・${member.user.username}`.slice(0, 100),
    type: ChannelType.GuildVoice,
    parent: setup.categoryId || null,
    permissionOverwrites: [
      { id: member.guild.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect] },
      { id: member.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.MoveMembers] }
    ],
    reason: 'NEXORA temporary voice room'
  });
  const control = await member.guild.channels.create({
    name: `تحكم-${member.user.username}`.slice(0, 100),
    type: ChannelType.GuildText,
    parent: setup.categoryId || null,
    topic: `nexora-voice-control:${room.id}:${member.id}`,
    permissionOverwrites: [
      { id: member.guild.id, allow: [PermissionFlagsBits.ViewChannel], deny: [PermissionFlagsBits.SendMessages] },
      { id: member.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
      { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels] }
    ],
    reason: 'NEXORA voice room control panel'
  });
  data.rooms[room.id] = { guildId: member.guild.id, ownerId: member.id, controlId: control.id };
  writeVoiceData(data);
  await control.send({
    content: `🎛️ **لوحة التحكم بالروم الصوتي**\nصاحب الروم: <@${member.id}>\nالروم: <#${room.id}>\nالأزرار أدناه متاحة لصاحب الروم والإدارة فقط.`,
    components: voicePanel(room.id)
  });
  await member.voice.setChannel(room).catch(() => null);
}

client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
  try {
    const data = readVoiceData();
    const setup = data.setups[newState.guild.id];
    if (newState.channelId && setup && newState.channelId === setup.createChannelId && !newState.member.user.bot) {
      await createTemporaryVoiceRoom(newState.member);
    }
    const oldRoomId = oldState.channelId;
    if (oldRoomId && data.rooms[oldRoomId]) {
      const oldRoom = oldState.guild.channels.cache.get(oldRoomId);
      if (oldRoom && oldRoom.members.size === 0) {
        const info = data.rooms[oldRoomId];
        delete data.rooms[oldRoomId];
        writeVoiceData(data);
        const control = await oldState.guild.channels.fetch(info.controlId).catch(() => null);
        if (control) await control.delete('NEXORA temporary voice room is empty').catch(() => null);
        await oldRoom.delete('NEXORA temporary voice room is empty').catch(() => null);
      }
    }
  } catch (error) {
    console.error('NEXORA voice room handler failed:', error);
  }
});

client.once(Events.ClientReady, readyClient => {
  require('./islamic').start(readyClient);
  console.log(`Logged in as ${readyClient.user.tag}`);
  readyClient.user.setActivity('NEXORA | /services help');
});


client.on(Events.GuildMemberRemove, member => {
  stats.record(member.guild.id, 'leave', member.id);
  sendGuildLog(member.guild, '📤 غادر العضو ' + member.user.tag + ' (' + member.id + ').').catch(() => null);
});

client.on(Events.GuildMemberAdd, async member => {
  const settings = readGuildSettings();
  const channelId = settings[member.guild.id]?.welcomeChannelId;
  if (!channelId) return;
  try {
    const channel = await member.guild.channels.fetch(channelId).catch(() => null);
    if (!channel?.isTextBased()) return;
    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle('ياهلا ومرحبا بك! 🎉')
      .setDescription('نورت السيرفر يا ' + member + ' 💙\nنتمنى لك وقتًا ممتعًا معنا!')
      .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
      .addFields({ name: 'أنت العضو رقم', value: '#' + member.guild.memberCount, inline: true })
      .setFooter({ text: 'NEXORA • Welcome' })
      .setTimestamp();
    await channel.send({ embeds: [embed] });
    await sendGuildLog(member.guild, '📥 انضم العضو ' + member.user.tag + ' (' + member.id + ').');
  } catch (error) { console.error('Welcome message failed:', error); }
});


function commandNameOf(interaction) {
  if (interaction.isChatInputCommand() && ['admin', 'services', 'security'].includes(interaction.commandName)) {
    return interaction.options.getSubcommand();
  }
  return interaction.commandName;
}

function requiredPermission(commandName) {
  const permissions = {
    'role-add': PermissionFlagsBits.ManageRoles,
    'role-remove': PermissionFlagsBits.ManageRoles,
    'ticket-setup': PermissionFlagsBits.ManageGuild,
    'welcome-setup': PermissionFlagsBits.ManageGuild,
    'log-setup': PermissionFlagsBits.ManageGuild,
    'voice-setup': PermissionFlagsBits.ManageGuild,
    'timeout': PermissionFlagsBits.ModerateMembers,
    'untimeout': PermissionFlagsBits.ModerateMembers,
    'kick': PermissionFlagsBits.KickMembers,
    'ban': PermissionFlagsBits.BanMembers,
    'clear': PermissionFlagsBits.ManageMessages,
    'say': PermissionFlagsBits.ManageMessages,
    'stats': PermissionFlagsBits.ManageGuild,
    'protection': PermissionFlagsBits.ManageGuild
  };
  return permissions[commandName] || null;
}

client.on(Events.InteractionCreate, async interaction => {
  if (interaction.isButton()) {
    try {
      if (interaction.customId.startsWith('nexora_voice:')) {
        const [, action, voiceId] = interaction.customId.split(':');
        const data = readVoiceData();
        const info = data.rooms[voiceId];
        if (!info || info.guildId !== interaction.guildId) return interaction.reply({ content: 'هذا الروم لم يعد موجودًا.', ephemeral: true });
        const isOwner = info.ownerId === interaction.user.id;
        const isAdmin = interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels);
        if (!isOwner && !isAdmin) return interaction.reply({ content: 'لوحة التحكم متاحة لصاحب الروم والإدارة فقط.', ephemeral: true });
        const room = await interaction.guild.channels.fetch(voiceId).catch(() => null);
        if (!room || room.type !== ChannelType.GuildVoice) return interaction.reply({ content: 'تعذر العثور على الروم الصوتي.', ephemeral: true });
        if (action === 'lock') await room.permissionOverwrites.edit(interaction.guild.id, { Connect: false });
        else if (action === 'unlock') await room.permissionOverwrites.edit(interaction.guild.id, { Connect: true });
        else if (action === 'hide') await room.permissionOverwrites.edit(interaction.guild.id, { ViewChannel: false, Connect: false });
        else if (action === 'show') await room.permissionOverwrites.edit(interaction.guild.id, { ViewChannel: true, Connect: true });
        else if (action === 'limit') await room.setUserLimit(room.userLimit === 5 ? 0 : 5);
        const labels = { lock: 'تم قفل الدخول.', unlock: 'تم فتح الدخول.', hide: 'تم إخفاء الروم.', show: 'تم إظهار الروم.', limit: `تم تحديث الحد إلى ${room.userLimit === 0 ? 'بدون حد' : room.userLimit + ' أعضاء'}.` };
        return interaction.reply({ content: `✅ ${labels[action] || 'تم تحديث الروم.'}`, ephemeral: true });
      }
      if (interaction.customId.startsWith('nexora_ticket_create:')) {
        const [, categoryId, roleId] = interaction.customId.split(':');
        const existing = interaction.guild.channels.cache.find(
          c => c.type === ChannelType.GuildText && c.topic === `nexora-ticket-owner:${interaction.user.id}`
        );
        if (existing) {
          return interaction.reply({ content: `عندك تذكرة مفتوحة بالفعل: ${existing}`, ephemeral: true });
        }

        const overwrites = [
          { id: interaction.guild.id, deny: [PermissionFlagsBits.ViewChannel] },
          { id: interaction.user.id, allow: [
            PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles,
            PermissionFlagsBits.EmbedLinks
          ] },
          { id: client.user.id, allow: [
            PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels
          ] }
        ];
        if (roleId !== 'none') {
          overwrites.push({ id: roleId, allow: [
            PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory
          ] });
        }

        const ticket = await interaction.guild.channels.create({
          name: `ticket-${interaction.user.username}`.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 80) + `-${interaction.user.id}`,
          type: ChannelType.GuildText,
          parent: categoryId === 'none' ? null : categoryId,
          topic: `nexora-ticket-owner:${interaction.user.id}`,
          permissionOverwrites: overwrites,
          reason: `Ticket opened by ${interaction.user.tag}`
        });

        const closeRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('nexora_ticket_close')
            .setLabel('إغلاق التذكرة')
            .setStyle(ButtonStyle.Danger)
        );
        const welcome = new EmbedBuilder()
          .setColor(0x5865F2)
          .setTitle('🎫 تذكرتك جاهزة')
          .setDescription(`أهلًا ${interaction.user}، اشرح لنا طلبك وسيقوم فريق الإدارة بمساعدتك.`)
          .setFooter({ text: 'NEXORA • Support' })
          .setTimestamp();
        await ticket.send({ content: roleId === 'none' ? `${interaction.user}` : `${interaction.user} <@&${roleId}>`, embeds: [welcome], components: [closeRow] });
        stats.record(interaction.guild.id, 'ticket_open', interaction.user.id);
        return interaction.reply({ content: `تم فتح تذكرتك: ${ticket}`, ephemeral: true });
      }

      if (interaction.customId === 'nexora_ticket_close') {
        const ownerId = interaction.channel.topic?.replace('nexora-ticket-owner:', '');
        const isOwner = ownerId === interaction.user.id;
        const canManage = interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels);
        if (!isOwner && !canManage) {
          return interaction.reply({ content: 'ما عندك صلاحية إغلاق هذه التذكرة.', ephemeral: true });
        }
        await interaction.deferReply({ ephemeral: true });
        const ticketChannel = interaction.channel;
        const messages = await ticketChannel.messages.fetch({ limit: 100 }).catch(() => null);
        if (messages) {
          const transcript = [...messages.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp)
            .map(message => {
              const attachments = [...message.attachments.values()].map(file => file.url).join(' ');
              return '[' + new Date(message.createdTimestamp).toISOString() + '] ' +
                message.author.tag + ': ' + (message.content || '') +
                (attachments ? ' [مرفقات: ' + attachments + ']' : '');
            }).join('\n');
          const transcriptFile = new AttachmentBuilder(Buffer.from(transcript || 'لا توجد رسائل نصية.', 'utf8'),
            { name: 'ticket-' + ticketChannel.id + '-transcript.txt' });
          await sendGuildLog(interaction.guild, '📁 نسخة محادثة التذكرة ' + ticketChannel.name +
            '، أغلقها ' + interaction.user.tag + '.', [transcriptFile]);
        }
        if (ownerId) {
          await ticketChannel.permissionOverwrites.edit(ownerId, {
            SendMessages: false,
            AttachFiles: false
          }).catch(() => null);
        }
        stats.record(interaction.guild.id, 'ticket_close', interaction.user.id);
        await sendGuildLog(interaction.guild, '🔒 أُغلقت التذكرة ' + ticketChannel.name + ' بواسطة ' + interaction.user.tag + '.');
        await interaction.editReply({ content: '🔒 تم إغلاق التذكرة، وسيتم حذفها خلال 5 ثوانٍ.' });
        setTimeout(async () => {
          await interaction.channel.delete('NEXORA ticket closed').catch(error => {
            console.error('Ticket deletion failed:', error);
          });
        }, 5000);
        return;
      }
    } catch (error) {
      console.error('Ticket system error:', error);
      const msg = { content: 'تعذر تنفيذ طلب التذكرة. تحقق من صلاحيات البوت.', ephemeral: true };
      if (interaction.deferred || interaction.replied) await interaction.followUp(msg).catch(() => null);
      else await interaction.reply(msg).catch(() => null);
    }
    return;
  }

  if (!interaction.isChatInputCommand()) return;
  const routedCommandName = commandNameOf(interaction);
  const neededPermission = requiredPermission(routedCommandName);
  if (neededPermission && !interaction.memberPermissions?.has(neededPermission)) {
    return interaction.reply({ content: 'ما عندك الصلاحية المطلوبة لاستخدام هذا الأمر.', ephemeral: true });
  }
  if (commandNameOf(interaction) === 'join') {
    const member = await interaction.guild.members.fetch(interaction.user.id);
    const channel = member.voice.channel;
    if (!channel) {
      return interaction.reply({ content: 'ادخل رومًا صوتيًا أولاً، ثم استخدم /join.', ephemeral: true });
    }

    const botMember = await interaction.guild.members.fetchMe();
    const permissions = channel.permissionsFor(botMember);
    if (!permissions?.has(PermissionFlagsBits.Connect) || !permissions?.has(PermissionFlagsBits.Speak)) {
      return interaction.reply({ content: 'أحتاج صلاحيتَي Connect وSpeak في هذا الروم الصوتي.', ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });
    try {
      const existing = getVoiceConnection(interaction.guild.id);
      if (existing) existing.destroy();

      const connection = joinVoiceChannel({
        channelId: channel.id,
        guildId: interaction.guild.id,
        adapterCreator: interaction.guild.voiceAdapterCreator,
        selfDeaf: false,
        selfMute: true
      });
      await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
      return interaction.editReply(`🔊 دخلت الروم الصوتي: **${channel.name}**`);
    } catch (error) {
      console.error('NEXORA voice join failed:', error);
      const connection = getVoiceConnection(interaction.guild.id);
      if (connection) connection.destroy();
      return interaction.editReply('تعذر دخولي للروم الصوتي. تأكد من صلاحيات Connect وSpeak ثم جرّب مرة أخرى.');
    }
  }

  if (commandNameOf(interaction) === 'leave') {
    const connection = getVoiceConnection(interaction.guild.id);
    if (!connection) {
      return interaction.reply({ content: 'أنا لست داخل أي روم صوتي في هذا السيرفر.', ephemeral: true });
    }
    connection.destroy();
    return interaction.reply({ content: '👋 خرجت من الروم الصوتي.', ephemeral: true });
  }

  if (commandNameOf(interaction) === 'voice-setup') {
    const category = interaction.options.getChannel('category');
    const guild = interaction.guild;
    const me = await guild.members.fetchMe();
    if (!me.permissions.has(PermissionFlagsBits.ManageChannels)) return interaction.reply({ content: 'البوت يحتاج صلاحية Manage Channels.', ephemeral: true });
    const data = readVoiceData();
    const existingId = data.setups[guild.id]?.createChannelId;
    if (existingId && guild.channels.cache.has(existingId)) return interaction.reply({ content: `نظام الرومات مفعّل بالفعل: <#${existingId}>.`, ephemeral: true });
    const createChannel = await guild.channels.create({
      name: '➕・إنشاء-روم',
      type: ChannelType.GuildVoice,
      parent: category?.id || null,
      reason: 'NEXORA voice room system setup'
    });
    data.setups[guild.id] = { createChannelId: createChannel.id, categoryId: category?.id || null };
    writeVoiceData(data);
    return interaction.reply({ content: `✅ تم إعداد نظام الرومات الصوتية. ادخل <#${createChannel.id}> لإنشاء رومك المؤقت، وستظهر لك قناة تحكم خاصة.`, ephemeral: true });
  }

  if (commandNameOf(interaction) === 'welcome-setup' || commandNameOf(interaction) === 'log-setup') {
    const channel = interaction.options.getChannel('channel', true);
    const botMember = await interaction.guild.members.fetchMe();
    const perms = channel.permissionsFor(botMember);
    if (!perms?.has(PermissionFlagsBits.ViewChannel) || !perms?.has(PermissionFlagsBits.SendMessages)) {
      return interaction.reply({ content: 'أحتاج صلاحيتَي View Channel وSend Messages في القناة المحددة.', ephemeral: true });
    }
    const settings = readGuildSettings();
    settings[interaction.guild.id] = settings[interaction.guild.id] || {};
    if (commandNameOf(interaction) === 'welcome-setup') {
      settings[interaction.guild.id].welcomeChannelId = channel.id;
      writeGuildSettings(settings);
      return interaction.reply({ content: '✅ تم ضبط قناة الترحيب: ' + channel, ephemeral: true });
    }
    settings[interaction.guild.id].logChannelId = channel.id;
    writeGuildSettings(settings);
    return interaction.reply({ content: '✅ تم ضبط قناة سجلات NEXORA: ' + channel, ephemeral: true });
  }
  if (commandNameOf(interaction) === 'ticket-setup') {
    const category = interaction.options.getChannel('category');
    const supportRole = interaction.options.getRole('support_role');
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`nexora_ticket_create:${category?.id || 'none'}:${supportRole?.id || 'none'}`)
        .setLabel('فتح تذكرة')
        .setEmoji('🎫')
        .setStyle(ButtonStyle.Primary)
    );
    const panel = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle('🎫 الدعم الفني')
      .setDescription('تحتاج مساعدة؟ اضغط الزر بالأسفل لفتح تذكرة خاصة والتواصل مع فريق الإدارة.')
      .setFooter({ text: 'NEXORA • Support Center' });
    return interaction.reply({ embeds: [panel], components: [row] });
  }

});

client.on(Events.InteractionCreate, async interaction => {
  if (!interaction.isChatInputCommand()) return;
  const routedCommandName = commandNameOf(interaction);
  const neededPermission = requiredPermission(routedCommandName);
  if (neededPermission && !interaction.memberPermissions?.has(neededPermission)) {
    return interaction.reply({ content: 'ما عندك الصلاحية المطلوبة لاستخدام هذا الأمر.', ephemeral: true });
  }

  try {
    const commandName = commandNameOf(interaction);

    if (commandName === 'protection') {
      const action = interaction.options.getString('action', true);
      const settings = readProtectionSettings();
      const enabled = settings[interaction.guild.id]?.enabled !== false;
      if (action === 'status') {
        return interaction.reply({ content: `🛡️ نظام حماية NEXORA: **${enabled ? 'مُفعّل' : 'مُعطّل'}**\\n• Anti-Spam: سرعة الرسائل والتكرار والمنشنات والروابط، مع تصعيد التايم من دقيقة إلى 5 ثم 15 دقيقة.\\n• Anti-Raid: تنبيه عند 8 انضمامات خلال 10 ثوانٍ.\\n• Anti-Nuke: رصد 3 إجراءات إدارية خطرة خلال 10 ثوانٍ = تايم 10 دقائق.`, ephemeral: true });
      }
      settings[interaction.guild.id] = { ...(settings[interaction.guild.id] || {}), enabled: action === 'enable' };
      writeProtectionSettings(settings);
      return interaction.reply({ content: action === 'enable' ? '🛡️ تم تشغيل نظام الحماية الكامل.' : 'تم إيقاف نظام الحماية.', ephemeral: true });
    }



    if (commandName === 'role-add' || commandName === 'role-remove') {
      const targetUser = interaction.options.getUser('member', true);
      const role = interaction.options.getRole('role', true);
      const target = await interaction.guild.members.fetch(targetUser.id);
      const botMember = await interaction.guild.members.fetchMe();

      if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
        return interaction.reply({ content: 'البوت يحتاج صلاحية Manage Roles.', ephemeral: true });
      }
      if (role.id === interaction.guild.id || role.managed ||
          role.position >= botMember.roles.highest.position) {
        return interaction.reply({ content: 'ما أقدر أتعامل مع هذه الرتبة. ارفع رتبة البوت فوقها وتأكد أنها ليست رتبة مُدارة.', ephemeral: true });
      }
      if (target.id === interaction.guild.ownerId ||
          target.roles.highest.position >= botMember.roles.highest.position) {
        return interaction.reply({ content: 'رتبة العضو أعلى من رتبة البوت أو مساوية لها.', ephemeral: true });
      }
      const actor = await interaction.guild.members.fetch(interaction.user.id);
      if (actor.id !== interaction.guild.ownerId && actor.roles.highest.position <= role.position) {
        return interaction.reply({ content: 'لا يمكنك إدارة رتبة مساوية لرتبتك أو أعلى منها.', ephemeral: true });
      }

      if (commandName === 'role-add') {
        await target.roles.add(role, `Role added by ${interaction.user.tag}`);
        await sendGuildLog(interaction.guild, '➕ أضاف ' + interaction.user.tag + ' رتبة ' + role.name + ' إلى ' + target.user.tag + '.');
        return interaction.reply({ content: `✅ تمت إضافة رتبة **${role.name}** إلى ${target}.` });
      }
      await target.roles.remove(role, `Role removed by ${interaction.user.tag}`);
      await sendGuildLog(interaction.guild, '➖ أزال ' + interaction.user.tag + ' رتبة ' + role.name + ' من ' + target.user.tag + '.');
      return interaction.reply({ content: `✅ تمت إزالة رتبة **${role.name}** من ${target}.` });
    }

    if (commandName === 'help') {
      return interaction.reply({
        content: '**NEXORA | قائمة الأوامر**\\n🛠️ **ADMIN**\\n/admin role-add و /admin role-remove — إدارة الرتب\\n/admin ticket-setup — إعداد التذاكر\\n/admin welcome-setup — إعداد الترحيب\\n/admin log-setup — إعداد سجلات البوت ونسخ التذاكر\\n/admin voice-setup — إعداد الرومات الصوتية\\n/admin timeout و /admin untimeout — إدارة التايم\\n/admin kick و /admin ban — العقوبات\\n/admin clear — حذف الرسائل\\n\\n⚙️ **SERVICES**\\n/services stats — الإحصائيات\\n/services ping — سرعة البوت\\n/services server و /services user — المعلومات\\n/services say — إرسال رسالة\\n/services join و /services leave — الرومات الصوتية\\n\\n🛡️ **SECURITY**\\n/security protection — إعدادات الحماية',
        ephemeral: true
      });
    }

    if (commandName === 'stats') {
      const period = interaction.options.getString('period') || 'month';
      return interaction.reply({ embeds: [stats.build(interaction.guild, period)], ephemeral: true });
    }

    if (commandName === 'ping') {
      return interaction.reply(`🏓 Pong! ${client.ws.ping}ms`);
    }

    if (commandName === 'server') {
      const g = interaction.guild;
      const embed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle(`معلومات ${g.name}`)
        .addFields(
          { name: 'الأعضاء', value: String(g.memberCount), inline: true },
          { name: 'معرّف السيرفر', value: g.id, inline: true },
          { name: 'تاريخ الإنشاء', value: `<t:${Math.floor(g.createdTimestamp / 1000)}:D>` }
        );
      return interaction.reply({ embeds: [embed] });
    }

    if (commandName === 'user') {
      const u = interaction.user;
      const embed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle('معلومات المستخدم')
        .setThumbnail(u.displayAvatarURL())
        .addFields(
          { name: 'الاسم', value: u.tag, inline: true },
          { name: 'تاريخ إنشاء الحساب', value: `<t:${Math.floor(u.createdTimestamp / 1000)}:D>` }
        );
      return interaction.reply({ embeds: [embed] });
    }

    if (commandName === 'say') {
      const text = interaction.options.getString('text', true);
      return interaction.reply({ content: text, allowedMentions: { parse: [] } });
    }

    if (commandName === 'clear') {
      if (!interaction.channel || !interaction.channel.isTextBased() || !interaction.channel.messages) {
        return interaction.reply({ content: 'هذا الأمر يعمل في القنوات النصية فقط.', ephemeral: true });
      }
      const amount = interaction.options.getInteger('amount', true);
      await interaction.deferReply({ ephemeral: true });
      const deleted = await interaction.channel.bulkDelete(amount, true);
      return interaction.editReply(`تم حذف ${deleted.size} رسالة. الرسائل الأقدم من 14 يومًا لا تُحذف بهذا الأمر.`);
    }

    if (commandName === 'timeout' || commandName === 'untimeout') {
      const targetUser = interaction.options.getUser('member', true);
      const reason = interaction.options.getString('reason') || (commandName === 'timeout' ? 'لم يُذكر سبب' : 'تم فك العقوبة');
      const target = await interaction.guild.members.fetch(targetUser.id);
      const botMember = await interaction.guild.members.fetchMe();

      if (!botMember.permissions.has(PermissionFlagsBits.ModerateMembers)) {
        return interaction.reply({ content: 'البوت يحتاج صلاحية Moderate Members (Timeout Members).', ephemeral: true });
      }
      if (!target.moderatable) {
        return interaction.reply({ content: 'لا أستطيع تنفيذ الإجراء على هذا العضو. تأكد أن رتبة البوت أعلى من رتبته وأنه ليس مالك السيرفر.', ephemeral: true });
      }
      const actor = await interaction.guild.members.fetch(interaction.user.id);
      if (target.id === interaction.guild.ownerId ||
          (actor.id !== interaction.guild.ownerId && target.roles.highest.position >= actor.roles.highest.position)) {
        return interaction.reply({ content: 'لا يمكنك تطبيق العقوبة على عضو رتبته مساوية لرتبتك أو أعلى منها.', ephemeral: true });
      }
      if (target.id === interaction.user.id) {
        return interaction.reply({ content: 'لا يمكنك تطبيق العقوبة على نفسك.', ephemeral: true });
      }

      if (commandName === 'timeout') {
        const minutes = interaction.options.getInteger('minutes', true);
        await target.timeout(minutes * 60 * 1000, reason);
        await sendGuildLog(interaction.guild, '🔇 تم إسكات ' + target.user.tag + ' لمدة ' + minutes + ' دقيقة بواسطة ' + interaction.user.tag + '. السبب: ' + reason);
        stats.record(interaction.guild.id, 'timeout', target.id);
        return interaction.reply({ content: `🔇 تم إسكات **${target.user.tag}** لمدة **${minutes} دقيقة**. السبب: ${reason}` });
      }

      if (!target.isCommunicationDisabled()) {
        return interaction.reply({ content: 'هذا العضو ليس عليه تايم حاليًا.', ephemeral: true });
      }
      await target.timeout(null, reason);
      await sendGuildLog(interaction.guild, '🔊 تم فك التايم عن ' + target.user.tag + ' بواسطة ' + interaction.user.tag + '. السبب: ' + reason);
      return interaction.reply({ content: `🔊 تم فك التايم عن **${target.user.tag}**.` });
    }

    if (commandName === 'kick' || commandName === 'ban') {
      const target = interaction.options.getUser('member', true);
      const reason = interaction.options.getString('reason') || 'لم يُذكر سبب';
      const member = await interaction.guild.members.fetch(target.id);
      const actor = await interaction.guild.members.fetch(interaction.user.id);
      if (target.id === interaction.guild.ownerId ||
          (actor.id !== interaction.guild.ownerId && member.roles.highest.position >= actor.roles.highest.position)) {
        return interaction.reply({ content: 'لا يمكنك تنفيذ هذا الإجراء على عضو رتبته مساوية لرتبتك أو أعلى منها.', ephemeral: true });
      }
      const canModerateTarget = commandName === 'kick' ? member.kickable : member.bannable;
      if (!canModerateTarget) {
        return interaction.reply({ content: 'لا أستطيع تنفيذ هذا الإجراء على العضو. تحقق من صلاحية Kick Members أو Ban Members ومن ترتيب الرتب.', ephemeral: true });
      }
      if (commandName === 'kick') { await member.kick(reason); stats.record(interaction.guild.id, 'kick', target.id); }
      else { await member.ban({ reason }); stats.record(interaction.guild.id, 'ban', target.id); }
      await sendGuildLog(interaction.guild, '⛔ ' + (commandName === 'kick' ? 'طرد' : 'حظر') + ' ' + target.tag + ' بواسطة ' + interaction.user.tag + '. السبب: ' + reason);
      return interaction.reply(`تم ${commandName === 'kick' ? 'طرد' : 'حظر'} **${target.tag}**. السبب: ${reason}`);
    }
  } catch (error) {
    console.error(error);
    const reply = { content: 'حدث خطأ أثناء تنفيذ الأمر. تحقق من صلاحيات البوت.', ephemeral: true };
    if (interaction.deferred || interaction.replied) await interaction.followUp(reply);
    else await interaction.reply(reply);
  }
});

client.login(process.env.DISCORD_TOKEN);
