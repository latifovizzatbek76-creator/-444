require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const TelegramBot = require('node-telegram-bot-api');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const db = require('./db');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const BOT_TOKEN = process.env.BOT_TOKEN || '8972409490:AAHM7p0_INWh6lkIuETK9Y1srvNs1swwt2s';
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID || '7943361979';
const JWT_SECRET = process.env.JWT_SECRET || 'bekmedia2024secret';

// ── BOT ──
const bot = new TelegramBot(BOT_TOKEN, { polling: true });

bot.onText(/\/start(.*)/, (msg, match) => {
  const chatId = String(msg.chat.id);
  const param = match[1].trim();

  if (param) {
    const user = db.getUserByToken(param);
    if (user) {
      db.updateUser(user.id, { dest_chat_id: chatId });
      bot.sendMessage(chatId,
        `✅ *BekMedia — Ulandi!*\n\nSalom, *${user.name}*! 👋\n\nKabinetingiz Telegram bilan ulandi.\nEndi barcha yangi lidlar shu yerga keladi! 🔥`,
        { parse_mode: 'Markdown' }
      );
      bot.sendMessage(ADMIN_CHAT_ID, `🔗 *${user.name}* (${user.business||''}) botni uladi.`, { parse_mode: 'Markdown' }).catch(()=>{});
      return;
    }
  }
  bot.sendMessage(chatId,
    `🚀 *BekMedia Leads Botiga Xush Kelibsiz!*\n\nLidlarni qabul qilish uchun kabinetingizni ulang:\n\n🌐 bekbot.onrender.com`,
    { parse_mode: 'Markdown' }
  );
});

// ── LEAD DELIVERY ──
async function deliverLead(lead, user) {
  const now = new Date().toLocaleString('ru-RU');
  const src = lead.source === 'Instagram' ? '📸' : '📘';
  const msg =
    `🧾 *Nomi:* Yangi заявка\n📝 *Ma'lumotlar:*\n` +
    (lead.region    ? `   1. Hudud: ${lead.region}\n` : '') +
    (lead.full_name ? `   2. Ism: ${lead.full_name}\n` : '') +
    (lead.phone     ? `   3. Telefon: ${lead.phone}\n` : '') +
    (lead.comment   ? `   4. Izoh: ${lead.comment}\n` : '') +
    (lead.phone2    ? `   5. Tel 2: ${lead.phone2}\n` : '') +
    `${src} *Manba:* ${lead.source}\n🗓️ *Sana:* ${now}`;

  let delivered = false;
  try {
    const dest = user.dest_type;
    const chatId = dest === 'group' ? user.dest_group_id : user.dest_chat_id;
    if (chatId) {
      await bot.sendMessage(chatId, msg, { parse_mode: 'Markdown' });
      await bot.sendMessage(chatId, '✅ *Telegram uchun tayyor*', { parse_mode: 'Markdown' });
      delivered = true;
    } else if (dest === 'sheets' && user.dest_sheets_url) {
      const axios = require('axios');
      await axios.post(user.dest_sheets_url, { name: lead.full_name, phone: lead.phone, region: lead.region, comment: lead.comment, source: lead.source, date: now });
      delivered = true;
    }
  } catch(e) { console.error('Delivery error:', e.message); }

  db.updateLead(lead.id, { delivered: delivered ? 1 : 0, delivered_at: new Date().toISOString() });
  return delivered;
}

// ── AUTH MIDDLEWARE ──
const auth = (req, res, next) => {
  const t = req.headers.authorization?.split(' ')[1];
  if (!t) return res.json({ ok: false, error: 'Token kerak' });
  try { req.userId = jwt.verify(t, JWT_SECRET).userId; next(); }
  catch { res.json({ ok: false, error: 'Token yaroqsiz' }); }
};

const adminAuth = (req, res, next) => {
  const t = req.headers.authorization?.split(' ')[1];
  if (t === 'admin_' + ADMIN_CHAT_ID) return next();
  res.json({ ok: false, error: 'Admin emas' });
};

// ── ROUTES ──
app.post('/api/register', async (req, res) => {
  const { name, phone, business, password } = req.body;
  if (!name || !phone) return res.json({ ok: false, error: 'Ism va telefon kerak' });
  if (db.getUserByPhone(phone)) return res.json({ ok: false, error: 'Bu telefon allaqachon ro\'yxatdan o\'tgan' });

  const token = uuidv4().replace(/-/g, '').slice(0, 16);
  const hashed = password ? await bcrypt.hash(password, 10) : await bcrypt.hash('1234', 10);
  const user = db.createUser({ name, phone, business: business||'', password: hashed, token });

  bot.sendMessage(ADMIN_CHAT_ID, `🔥 *Yangi ro'yxatdan o'tish!*\n\n👤 ${name}\n📞 ${phone}\n💼 ${business||'—'}`, { parse_mode: 'Markdown' }).catch(()=>{});
  res.json({ ok: true, token: user.token, userId: user.id });
});

app.post('/api/login', async (req, res) => {
  const { phone, password } = req.body;
  const user = db.getUserByPhone(phone);
  if (!user) return res.json({ ok: false, error: 'Foydalanuvchi topilmadi' });
  const ok = await bcrypt.compare(password, user.password);
  if (!ok) return res.json({ ok: false, error: 'Noto\'g\'ri parol' });
  const jwtToken = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: '30d' });
  const { password: _, ...safe } = user;
  res.json({ ok: true, token: jwtToken, user: safe });
});

app.get('/api/me', auth, (req, res) => {
  const user = db.getUserById(req.userId);
  if (!user) return res.json({ ok: false });
  const { password: _, ...safe } = user;
  res.json({ ok: true, user: safe });
});

app.post('/api/settings/dest', auth, (req, res) => {
  const { dest_type, dest_chat_id, dest_group_id, dest_sheets_url } = req.body;
  db.updateUser(req.userId, { dest_type, dest_chat_id: dest_chat_id||null, dest_group_id: dest_group_id||null, dest_sheets_url: dest_sheets_url||null });
  res.json({ ok: true });
});

app.get('/api/bot-link', auth, (req, res) => {
  const user = db.getUserById(req.userId);
  res.json({ ok: true, link: `https://t.me/bekmediauzbot?start=${user.token}` });
});

app.get('/api/leads', auth, (req, res) => {
  res.json({ ok: true, leads: db.getLeadsByUser(req.userId) });
});

// ── LEAD RECEIVE ──
app.post('/api/lead', async (req, res) => {
  const { user_token, full_name, phone, phone2, region, comment, source } = req.body;
  const user = db.getUserByToken(user_token);
  if (!user) return res.json({ ok: false, error: 'Token topilmadi' });

  const lead = db.createLead({ user_id: user.id, full_name: full_name||'', phone: phone||'', phone2: phone2||'', region: region||'', comment: comment||'', source: source||'Facebook', dest_type: user.dest_type });
  const delivered = await deliverLead(lead, user);
  res.json({ ok: true, delivered, leadId: lead.id });
});

// ── ADMIN ──
app.get('/api/admin/stats', adminAuth, (req, res) => res.json({ ok: true, ...db.getStats() }));
app.get('/api/admin/users', adminAuth, (req, res) => res.json({ ok: true, users: db.getAllUsers().map(({password,...u})=>u) }));
app.get('/api/admin/leads', adminAuth, (req, res) => res.json({ ok: true, leads: db.getAllLeads() }));

app.post('/api/admin/broadcast', adminAuth, async (req, res) => {
  const { message } = req.body;
  const users = db.getAllUsers().filter(u => u.dest_chat_id && u.status === 'active');
  let sent = 0;
  for (const u of users) {
    try { await bot.sendMessage(u.dest_chat_id, message, { parse_mode: 'Markdown' }); sent++; } catch(e) {}
  }
  res.json({ ok: true, sent });
});

app.post('/api/admin/test-lead', adminAuth, async (req, res) => {
  const { user_token } = req.body;
  const user = db.getUserByToken(user_token);
  if (!user) return res.json({ ok: false, error: 'Token topilmadi' });
  const lead = db.createLead({ user_id: user.id, full_name: 'Test Foydalanuvchi', phone: '+998901234567', region: 'Toshkent', comment: 'Bu test lid', source: 'Facebook', dest_type: user.dest_type });
  const delivered = await deliverLead(lead, user);
  res.json({ ok: true, delivered });
});

app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`✅ BekMedia: http://localhost:${PORT}`));
