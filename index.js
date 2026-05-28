// Pure JavaScript JSON database - no native modules needed
const fs = require('fs');
const path = require('path');

const DB_FILE = path.join(__dirname, '../data.json');

// Default structure
const defaultData = {
  users: [],
  leads: [],
  nextUserId: 1,
  nextLeadId: 1
};

function load() {
  try {
    if (fs.existsSync(DB_FILE)) {
      return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    }
  } catch(e) {}
  return JSON.parse(JSON.stringify(defaultData));
}

function save(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

const db = {
  // USER METHODS
  createUser(data) {
    const d = load();
    const user = { id: d.nextUserId++, ...data,
      leads_count: 0, leads_month: 0,
      dest_type: 'telegram',
      dest_chat_id: null, dest_group_id: null, dest_sheets_url: null,
      plan: 'trial', status: 'active',
      created_at: new Date().toISOString()
    };
    d.users.push(user);
    save(d);
    return user;
  },
  getUserByPhone(phone) {
    return load().users.find(u => u.phone === phone) || null;
  },
  getUserByEmail(email) {
    return load().users.find(u => u.email === email) || null;
  },
  getUserByToken(token) {
    return load().users.find(u => u.token === token) || null;
  },
  getUserById(id) {
    return load().users.find(u => u.id === id) || null;
  },
  updateUser(id, fields) {
    const d = load();
    const i = d.users.findIndex(u => u.id === id);
    if (i >= 0) { d.users[i] = { ...d.users[i], ...fields }; save(d); }
    return d.users[i];
  },
  getAllUsers() {
    return load().users;
  },

  // LEAD METHODS
  createLead(data) {
    const d = load();
    const lead = { id: d.nextLeadId++, ...data,
      delivered: 0, delivered_at: null,
      created_at: new Date().toISOString()
    };
    d.leads.push(lead);
    // increment user leads
    const ui = d.users.findIndex(u => u.id === data.user_id);
    if (ui >= 0) { d.users[ui].leads_count++; d.users[ui].leads_month++; }
    save(d);
    return lead;
  },
  updateLead(id, fields) {
    const d = load();
    const i = d.leads.findIndex(l => l.id === id);
    if (i >= 0) { d.leads[i] = { ...d.leads[i], ...fields }; save(d); }
  },
  getLeadsByUser(userId) {
    return load().leads.filter(l => l.user_id === userId).reverse().slice(0, 50);
  },
  getAllLeads() {
    const d = load();
    return d.leads.map(l => {
      const u = d.users.find(u => u.id === l.user_id);
      return { ...l, user_name: u?.name, business: u?.business };
    }).reverse().slice(0, 200);
  },
  getStats() {
    const d = load();
    const today = new Date().toISOString().slice(0, 10);
    return {
      totalUsers: d.users.length,
      totalLeads: d.leads.length,
      todayLeads: d.leads.filter(l => l.created_at?.startsWith(today)).length,
      delivered: d.leads.filter(l => l.delivered).length
    };
  }
};

module.exports = db;
