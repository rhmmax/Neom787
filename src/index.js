require('dotenv').config();
const {
  Client, GatewayIntentBits, Events, EmbedBuilder, PermissionFlagsBits
} = require('discord.js');

if (!process.env.DISCORD_TOKEN) {
  throw new Error('Missing DISCORD_TOKEN environment variable.');
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers]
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
  if (!interaction.isChatInputCommand()) return;

  try {
    const { commandName } = interaction;

    if (commandName === 'help') {
      return interaction.reply({ content: '**أوامر Neom787**\\n`/ping` — سرعة الاستجابة\\n`/server` — معلومات السيرفر\\n`/user` — معلومات حسابك\\n`/say` — إرسال رسالة\\n`/clear` — حذف رسائل\\n`/kick` — طرد عضو\\n`/ban` — حظر عضو', ephemeral: true });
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
