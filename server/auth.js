
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { getDb, save, id } from './store.js';

const hashToken = (v) => crypto.createHash('sha256').update(v).digest('hex');
export async function ensureAdmin() {
  const db = getDb();
  const username = process.env.ADMIN_USERNAME || 'ADMIN';
  const password = process.env.ADMIN_PASSWORD;
  if (!password || password === 'change_this_to_a_strong_password') {
    console.warn('ADMIN_PASSWORD belum diatur di .env. Login admin dinonaktifkan sampai password diganti.');
    return;
  }
  let user = db.users.find(u => u.username.toLowerCase() === username.toLowerCase());
  const passwordHash = await bcrypt.hash(password, 12);
  if (!user) db.users.push({ id:id(), username, passwordHash, role:'admin', active:true, createdAt:Date.now() });
  else { user.passwordHash = passwordHash; user.role = 'admin'; user.active = true; }
  save();
}
export async function createSession(user) {
  const db = getDb();
  const token = crypto.randomBytes(32).toString('hex');
  db.sessions = db.sessions.filter(s => s.expiresAt > Date.now());
  db.sessions.push({ tokenHash:hashToken(token), userId:user.id, expiresAt:Date.now()+1000*60*60*24*14 });
  save();
  return token;
}
export function findSession(token) {
  if (!token) return null;
  const db = getDb();
  const s = db.sessions.find(x => x.tokenHash === hashToken(token) && x.expiresAt > Date.now());
  if (!s) return null;
  const u = db.users.find(x => x.id === s.userId && x.active);
  return u || null;
}
export function deleteSession(token) {
  const db = getDb();
  db.sessions = db.sessions.filter(s => s.tokenHash !== hashToken(token));
  save();
}
export async function verifyPassword(user, password) {
  return bcrypt.compare(password, user.passwordHash);
}
