import { readFileSync } from 'fs';
import mysql from 'mysql2/promise';

const env = {};
for (const line of readFileSync('.env.local', 'utf-8').split('\n')) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m) env[m[1]] = m[2];
}

const pool = mysql.createPool({
  host: env.DB_HOST, port: Number(env.DB_PORT || 3306),
  user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME,
  charset: 'utf8mb4',
});

const conn = await pool.getConnection();
const [agents] = await conn.query("SELECT id, name, vendor, website, tagline, description FROM subject WHERE type='agent' ORDER BY name");

console.log(`共 ${agents.length} 个 Agent:\n`);
for (const a of agents) {
  console.log(`${a.name} | ${a.vendor} | ${a.website || ''} | tagline: ${a.tagline || ''}`);
}

conn.release();
await pool.end();
