require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const {
  Client, GatewayIntentBits, Events, EmbedBuilder, PermissionFlagsBits, AuditLogEvent,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType
} = require('discord.js');

if (!process.env.DISCORD_TOKEN) {
  throw new Error('Missing DISCORD_TOKEN environment variable.');
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildModeration]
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
  if (message.member.permissions.has(PermissionFlagsBits.ManageMessages)) return;
  const settings = readProtectionSettings();
  if (settings[message.guild.id]?.enabled === false) return;

  const now = Date.now();
  const key = `${message.guild.id}:${message.author.id}`;
  const recent = (spamWindows.get(key) || []).filter(timestamp => now - timestamp < 5000);
  recent.push(now);
  spamWindows.set(key, recent);

  if (recent.length >= 5) {
    spamWindows.delete(key);
    if (message.member.moderatable && !message.member.isCommunicationDisabled()) {
      try {
        await message.member.timeout(60 * 1000, 'NEXORA Anti-Spam: 5 messages within 5 seconds');
        await message.channel.send({ content: `🔇 تم تطبيق تايم تلقائي لمدة دقيقة على <@${message.author.id}> بسبب التكرار.`, allowedMentions: { users: [message.author.id] } });
      } catch (error) {
        console.error('Anti-spam action failed:', error);
      }
    }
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

client.once(Events.ClientReady, readyClient => {
  console.log(`Logged in as ${readyClient.user.tag}`);
  readyClient.user.setActivity('Neom787 | /help');
});


client.on(Events.GuildMemberAdd, async member => {
  if (member.guild.id !== '1492065493668855820') return;

  try {
    const channel = await member.guild.channels.fetch('1492077835148460103');
    if (!channel || !channel.isTextBased()) {
      console.error('Welcome channel is missing or is not a text channel.');
      return;
    }

    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle('ياهلا ومرحبا بك! 🎉')
      .setDescription(`نورت السيرفر يا ${member} 💙\nنتمنى لك وقتًا ممتعًا معنا!`)
      .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
      .addFields({ name: 'أنت العضو رقم', value: `#${member.guild.memberCount}`, inline: true })
      .setFooter({ text: 'NEXORA • Welcome' })
      .setTimestamp();

    await channel.send({ embeds: [embed] });
  } catch (error) {
    console.error('Welcome message failed:', error);
  }
});


client.on(Events.InteractionCreate, async interaction => {
  if (interaction.isButton()) {
    try {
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
          name: `ticket-${interaction.user.username}`.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 90),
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
        return interaction.reply({ content: `تم فتح تذكرتك: ${ticket}`, ephemeral: true });
      }

      if (interaction.customId === 'nexora_ticket_close') {
        const ownerId = interaction.channel.topic?.replace('nexora-ticket-owner:', '');
        const isOwner = ownerId === interaction.user.id;
        const canManage = interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels);
        if (!isOwner && !canManage) {
          return interaction.reply({ content: 'ما عندك صلاحية إغلاق هذه التذكرة.', ephemeral: true });
        }
        if (ownerId) {
          await interaction.channel.permissionOverwrites.edit(ownerId, {
            SendMessages: false,
            AttachFiles: false
          }).catch(() => null);
        }
        await interaction.channel.setName(`closed-${interaction.channel.name}`.slice(0, 100)).catch(() => null);
        await interaction.reply({ content: '🔒 تم إغلاق التذكرة. يمكن للإدارة مراجعتها.' });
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
  if (interaction.commandName === 'ticket-setup') {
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

  try {
    const { commandName } = interaction;

    if (commandName === 'protection') {
      const action = interaction.options.getString('action', true);
      const settings = readProtectionSettings();
      const enabled = settings[interaction.guild.id]?.enabled !== false;
      if (action === 'status') {
        return interaction.reply({ content: `🛡️ نظام حماية NEXORA: **${enabled ? 'مُفعّل' : 'مُعطّل'}**\\n• Anti-Spam: 5 رسائل خلال 5 ثوانٍ = تايم دقيقة.\\n• Anti-Raid: تنبيه عند 8 انضمامات خلال 10 ثوانٍ.\\n• Anti-Nuke: رصد 3 إجراءات إدارية خطرة خلال 10 ثوانٍ = تايم 10 دقائق.`, ephemeral: true });
      }
      settings[interaction.guild.id] = { enabled: action === 'enable' };
      writeProtectionSettings(settings);
      return interaction.reply({ content: action === 'enable' ? '🛡️ تم تشغيل نظام Anti-Spam.' : 'تم إيقاف نظام Anti-Spam.', ephemeral: true });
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
        return interaction.reply({ content: `✅ تمت إضافة رتبة **${role.name}** إلى ${target}.` });
      }
      await target.roles.remove(role, `Role removed by ${interaction.user.tag}`);
      return interaction.reply({ content: `✅ تمت إزالة رتبة **${role.name}** من ${target}.` });
    }

    if (commandName === 'help') {
      return interaction.reply({ content: '**أوامر Neom787**\\n`/ping` — سرعة الاستجابة\\n`/server` — معلومات السيرفر\\n`/user` — معلومات حسابك\\n`/say` — إرسال رسالة\\n`/clear` — حذف رسائل\\n`/kick` — طرد عضو\\n`/ban` — حظر عضو\n`/ticket-setup` — إعداد التذاكر\n`/role-add` — إضافة رتبة\n`/role-remove` — إزالة رتبة\\n`/timeout` — إسكات عضو مؤقتًا\\n`/untimeout` — فك الإسكات\\n`/protection` — إعدادات الحماية', ephemeral: true });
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
      if (target.id === interaction.user.id) {
        return interaction.reply({ content: 'لا يمكنك تطبيق العقوبة على نفسك.', ephemeral: true });
      }

      if (commandName === 'timeout') {
        const minutes = interaction.options.getInteger('minutes', true);
        await target.timeout(minutes * 60 * 1000, reason);
        return interaction.reply({ content: `🔇 تم إسكات **${target.user.tag}** لمدة **${minutes} دقيقة**. السبب: ${reason}` });
      }

      if (!target.isCommunicationDisabled()) {
        return interaction.reply({ content: 'هذا العضو ليس عليه تايم حاليًا.', ephemeral: true });
      }
      await target.timeout(null, reason);
      return interaction.reply({ content: `🔊 تم فك التايم عن **${target.user.tag}**.` });
    }

    if (commandName === 'kick' || commandName === 'ban') {
      const target = interaction.options.getUser('member', true);
      const reason = interaction.options.getString('reason') || 'لم يُذكر سبب';
      const member = await interaction.guild.members.fetch(target.id);
      if (!member.moderatable) {
        return interaction.reply({ content: 'لا أستطيع تنفيذ الإجراء على هذا العضو. تحقق من صلاحياتي وترتيب الرتب.', ephemeral: true });
      }
      if (commandName === 'kick') await member.kick(reason);
      else await member.ban({ reason });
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
