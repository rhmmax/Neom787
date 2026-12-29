const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');

const commands = [
  new SlashCommandBuilder().setName('setup').setDescription('إنشاء قنوات مناسبة لنوعية السيرفر')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('role-add').setDescription('إضافة رتبة لعضو')
    .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))
    .addRoleOption(o => o.setName('role').setDescription('الرتبة').setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
  new SlashCommandBuilder().setName('role-remove').setDescription('إزالة رتبة من عضو')
    .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))
    .addRoleOption(o => o.setName('role').setDescription('الرتبة').setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),
  new SlashCommandBuilder().setName('ticket-setup').setDescription('إنشاء لوحة نظام التذاكر')
    .addChannelOption(o => o.setName('category').setDescription('تصنيف قنوات التذاكر').addChannelTypes(4))
    .addRoleOption(o => o.setName('support_role').setDescription('رتبة فريق الدعم'))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('voice-setup').setDescription('إعداد نظام الرومات الصوتية المؤقتة')
    .addChannelOption(o => o.setName('category').setDescription('تصنيف الرومات الصوتية والتحكم').addChannelTypes(4))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('join').setDescription('إدخال البوت إلى رومك الصوتي'),
  new SlashCommandBuilder().setName('leave').setDescription('إخراج البوت من الروم الصوتي'),
  new SlashCommandBuilder().setName('help').setDescription('يعرض قائمة أوامر البوت'),
  new SlashCommandBuilder().setName('protection').setDescription('التحكم بنظام حماية السيرفر')
    .addStringOption(o => o.setName('action').setDescription('الإجراء').setRequired(true)
      .addChoices(
        { name: 'تشغيل الحماية', value: 'enable' },
        { name: 'إيقاف الحماية', value: 'disable' },
        { name: 'حالة الحماية', value: 'status' }
      ))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('stats').setDescription('عرض إحصائيات السيرفر')
    .addStringOption(o => o.setName('period').setDescription('الفترة الزمنية').addChoices(
      { name: 'اليوم', value: 'day' }, { name: 'آخر 7 أيام', value: 'week' }, { name: 'آخر 30 يومًا', value: 'month' }
    ))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName('ping').setDescription('يعرض سرعة استجابة البوت'),
  new SlashCommandBuilder().setName('server').setDescription('يعرض معلومات السيرفر'),
  new SlashCommandBuilder().setName('user').setDescription('يعرض معلومات حسابك'),
  new SlashCommandBuilder().setName('say').setDescription('يرسل رسالة باسم البوت')
    .addStringOption(o => o.setName('text').setDescription('نص الرسالة').setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),
  new SlashCommandBuilder().setName('clear').setDescription('يحذف عددًا من الرسائل')
    .addIntegerOption(o => o.setName('amount').setDescription('عدد الرسائل من 1 إلى 100').setMinValue(1).setMaxValue(100).setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),
  new SlashCommandBuilder().setName('timeout').setDescription('إسكات عضو مؤقتًا')
    .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))
    .addIntegerOption(o => o.setName('minutes').setDescription('المدة بالدقائق (1 إلى 40320)').setMinValue(1).setMaxValue(40320).setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('سبب العقوبة'))
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
  new SlashCommandBuilder().setName('untimeout').setDescription('فك الإسكات عن عضو')
    .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('سبب فك العقوبة'))
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
  new SlashCommandBuilder().setName('kick').setDescription('طرد عضو')
    .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('السبب'))
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers),
  new SlashCommandBuilder().setName('ban').setDescription('حظر عضو')
    .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('السبب'))
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
].map(c => c.toJSON());

module.exports = commands;
