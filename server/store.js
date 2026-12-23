
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DATA_DIR = path.resolve('data');
const FILE = path.join(DATA_DIR, 'db.json');
const defaultData = () => ({
  users: [], sessions: [], models: [], tools: [], chats: [], messages: [], usage: [],
  settings: { freeQuota: 8, resetHours: 5, whatsapp: '', siteName: 'BINZX AI' }
});
let db;
export function initStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(FILE)) fs.writeFileSync(FILE, JSON.stringify(defaultData(), null, 2));
  db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  for (const [k,v] of Object.entries(defaultData())) if (db[k] === undefined) db[k] = v;
  if (db.models.length === 0) {
    db.models.push({
      id: crypto.randomUUID(),
      name: 'DeepSeek V4 Flash',
      endpoint: '/api/deepseek-v4-flash',
      description: 'Model Nexa API — DeepSeek V4 Flash',
      provider: 'Nexa',
      access: 'free',
      active: true,
      createdAt: Date.now()
    });
  }
  save();
}
export function getDb() { if (!db) initStore(); return db; }
export function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = FILE + '.' + crypto.randomUUID() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}
export function id() { return crypto.randomUUID(); }
