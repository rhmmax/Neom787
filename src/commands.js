const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');

const admin = new SlashCommandBuilder()
  .setName('admin')
  .setDescription('أوامر الإدارة والعقوبات')
  .addSubcommand(s => s.setName('role-add').setDescription('إضافة رتبة لعضو')
    .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))
    .addRoleOption(o => o.setName('role').setDescription('الرتبة').setRequired(true)))
  .addSubcommand(s => s.setName('role-remove').setDescription('إزالة رتبة من عضو')
    .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))
    .addRoleOption(o => o.setName('role').setDescription('الرتبة').setRequired(true)))
  .addSubcommand(s => s.setName('ticket-setup').setDescription('إنشاء لوحة نظام التذاكر')
    .addChannelOption(o => o.setName('category').setDescription('تصنيف قنوات التذاكر').addChannelTypes(4))
    .addRoleOption(o => o.setName('support_role').setDescription('رتبة فريق الدعم')))
  .addSubcommand(s => s.setName('welcome-setup').setDescription('تحديد قناة رسائل الترحيب')
    .addChannelOption(o => o.setName('channel').setDescription('قناة الترحيب').addChannelTypes(0).setRequired(true)))
  .addSubcommand(s => s.setName('log-setup').setDescription('تحديد قناة سجلات البوت')
    .addChannelOption(o => o.setName('channel').setDescription('قناة السجلات').addChannelTypes(0).setRequired(true)))
  .addSubcommand(s => s.setName('voice-setup').setDescription('إعداد الرومات الصوتية المؤقتة')
    .addChannelOption(o => o.setName('category').setDescription('تصنيف الرومات الصوتية').addChannelTypes(4)))
  .addSubcommand(s => s.setName('timeout').setDescription('إسكات عضو مؤقتًا')
    .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))
    .addIntegerOption(o => o.setName('minutes').setDescription('المدة بالدقائق').setMinValue(1).setMaxValue(40320).setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('سبب العقوبة')))
  .addSubcommand(s => s.setName('untimeout').setDescription('فك الإسكات عن عضو')
    .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('سبب فك العقوبة')))
  .addSubcommand(s => s.setName('kick').setDescription('طرد عضو')
    .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('السبب')))
  .addSubcommand(s => s.setName('ban').setDescription('حظر عضو')
    .addUserOption(o => o.setName('member').setDescription('العضو').setRequired(true))
    .addStringOption(o => o.setName('reason').setDescription('السبب')))
  .addSubcommand(s => s.setName('clear').setDescription('حذف عدد من الرسائل')
    .addIntegerOption(o => o.setName('amount').setDescription('عدد الرسائل من 1 إلى 100').setMinValue(1).setMaxValue(100).setRequired(true)));

const services = new SlashCommandBuilder()
  .setName('services')
  .setDescription('أوامر الخدمات والمعلومات')
  .addSubcommand(s => s.setName('help').setDescription('عرض قائمة أوامر NEXORA'))
  .addSubcommand(s => s.setName('stats').setDescription('إحصائيات السيرفر')
    .addStringOption(o => o.setName('period').setDescription('الفترة الزمنية').addChoices(
      { name: 'اليوم', value: 'day' }, { name: 'آخر 7 أيام', value: 'week' }, { name: 'آخر 30 يومًا', value: 'month' })))
  .addSubcommand(s => s.setName('ping').setDescription('سرعة استجابة البوت'))
  .addSubcommand(s => s.setName('server').setDescription('معلومات السيرفر'))
  .addSubcommand(s => s.setName('user').setDescription('معلومات حسابك'))
  .addSubcommand(s => s.setName('say').setDescription('إرسال رسالة باسم البوت')
    .addStringOption(o => o.setName('text').setDescription('نص الرسالة').setRequired(true)))
  .addSubcommand(s => s.setName('join').setDescription('إدخال البوت إلى رومك الصوتي'))
  .addSubcommand(s => s.setName('leave').setDescription('إخراج البوت من الروم الصوتي'));

const security = new SlashCommandBuilder()
  .setName('security')
  .setDescription('أوامر حماية السيرفر')
  .addSubcommand(s => s.setName('protection').setDescription('تشغيل أو إيقاف الحماية أو عرض حالتها')
    .addStringOption(o => o.setName('action').setDescription('الإجراء').setRequired(true)
      .addChoices(
        { name: 'تشغيل الحماية', value: 'enable' },
        { name: 'إيقاف الحماية', value: 'disable' },
        { name: 'حالة الحماية', value: 'status' }
      )));


const islamic = new SlashCommandBuilder()
  .setName('islamic')
  .setDescription('النشر التلقائي للأذكار والآيات')
  .addSubcommand(s => s.setName('setup').setDescription('تحديد قناة النشر التلقائي')
    .addChannelOption(o => o.setName('channel').setDescription('قناة الأذكار والآيات').addChannelTypes(0).setRequired(true)))
  .addSubcommand(s => s.setName('enable').setDescription('تشغيل النشر التلقائي'))
  .addSubcommand(s => s.setName('disable').setDescription('إيقاف النشر التلقائي'))
  .addSubcommand(s => s.setName('status').setDescription('عرض حالة النشر التلقائي'));

module.exports = [admin, services, security, islamic].map(command => command.toJSON());
