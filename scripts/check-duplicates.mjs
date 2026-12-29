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

// Check for duplicate names (case-insensitive)
const [dups] = await conn.query(`
  SELECT LOWER(name) as lower_name, GROUP_CONCAT(id) as ids, GROUP_CONCAT(name SEPARATOR ' | ') as names, type
  FROM subject
  GROUP BY LOWER(name), type
  HAVING COUNT(*) > 1
  ORDER BY type
`);
console.log('=== 重复名称检查 ===');
console.log(dups);

// Also check all subjects to look for potential duplicates manually
const [all] = await conn.query('SELECT id, name, vendor, type FROM subject ORDER BY type, name');
console.log('\n=== 全部对象列表 ===');
for (const s of all) {
  console.log(`${s.type}\t${s.id}\t${s.name}\t${s.vendor}`);
}

// Check specifically for cursor and grok
const [cursorGrok] = await conn.query("SELECT id, name, vendor, type FROM subject WHERE name LIKE '%cursor%' OR name LIKE '%Cursor%' OR name LIKE '%grok%' OR name LIKE '%Grok%' OR name LIKE '%build%' OR name LIKE '%Build%'");
console.log('\n=== Cursor/Grok/Build 相关 ===');
console.log(cursorGrok);

conn.release();
await pool.end();
