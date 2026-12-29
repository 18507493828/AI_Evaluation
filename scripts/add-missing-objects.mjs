#!/usr/bin/env node
import { readFileSync } from 'fs';
import mysql from 'mysql2/promise';

const BATCH = JSON.parse(readFileSync(new URL('./data/missing-objects.json', import.meta.url), 'utf-8'));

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

async function main() {
  const conn = await pool.getConnection();
  let added = 0, skipped = 0;
  for (const s of BATCH) {
    const [exists] = await conn.query('SELECT id FROM subject WHERE id=?', [s.id]);
    if (exists.length) { skipped++; continue; }
    await conn.query(
      `INSERT INTO subject (id, name, vendor, type, version, tagline, description, website, tags, logo_text, accent, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?, NOW())`,
      [s.id, s.name, s.vendor, s.type, s.version || '', s.tagline || '', s.description || '',
       s.website || '', JSON.stringify(s.tags || []), s.logo_text || s.name.slice(0,2), s.accent || '#4f46e5']
    );
    added++;
    console.log(`+ ${s.type}: ${s.name} (${s.vendor})`);
  }
  // 补 GitHub 仓库信息（工具类）
  for (const s of BATCH) {
    if (s.type !== 'tool' || !s.github_repo) continue;
    const [exists] = await conn.query('SELECT subject_id FROM subject_repo WHERE subject_id=?', [s.id]);
    if (exists.length) continue;
    try {
      const resp = await fetch(`https://api.github.com/repos/${s.github_repo}`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'AI-Eval-Hub' },
        signal: AbortSignal.timeout(15000),
      });
      if (!resp.ok) continue;
      const data = await resp.json();
      await conn.query(
        `INSERT INTO subject_repo (subject_id, repo_full_name, description, html_url, stargazers_count, forks_count, open_issues_count, language, license, pushed_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [s.id, data.full_name, data.description, data.html_url,
         data.stargazers_count, data.forks_count, data.open_issues_count,
         data.language, data.license?.spdx_id || '', data.pushed_at]
      );
      console.log(`  repo: ${s.github_repo} (${data.stargazers_count} stars)`);
    } catch { /* skip */ }
  }
  console.log(`\nDone: ${added} added, ${skipped} skipped (already exist)`);
  conn.release();
  await pool.end();
}

main().catch(e => { console.error(e); process.exit(1); });
