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

const [agents] = await conn.query("SELECT id, name, vendor, website, description FROM subject WHERE type='agent' ORDER BY name");
const [tools] = await conn.query("SELECT id, name, vendor, website, description FROM subject WHERE type='tool' ORDER BY name");

console.log('========== Agent 全部对象 ==========');
for (const a of agents) {
  console.log(`  ${a.id} | ${a.name} | ${a.vendor} | ${a.website || ''}`);
}

console.log('\n========== Tool 全部对象 ==========');
for (const t of tools) {
  console.log(`  ${t.id} | ${t.name} | ${t.vendor} | ${t.website || ''}`);
}

// Cross-category: agent name appears in tool or vice versa
console.log('\n========== 跨类别检查 ==========');
const agentClean = agents.map(a => ({ id: a.id, name: a.name.toLowerCase().replace(/[^a-z0-9]/g, ''), raw: a.name }));
const toolClean = tools.map(t => ({ id: t.id, name: t.name.toLowerCase().replace(/[^a-z0-9]/g, ''), raw: t.name }));

for (const a of agentClean) {
  for (const t of toolClean) {
    if (a.name === t.name || (a.name.length > 3 && t.name.includes(a.name)) || (t.name.length > 3 && a.name.includes(t.name))) {
      console.log(`  跨类别: Agent "${a.raw}" vs Tool "${t.raw}"`);
    }
  }
}

// Same website within agent
console.log('\n========== 相同 website (Agent) ==========');
const aSites = {};
for (const a of agents) {
  if (a.website) {
    const key = a.website.replace(/\/$/, '').toLowerCase();
    if (!aSites[key]) aSites[key] = [];
    aSites[key].push(a);
  }
}
for (const [url, items] of Object.entries(aSites)) {
  if (items.length > 1) console.log(`  ${url}: ${items.map(i => i.name).join(', ')}`);
}

// Same website within tool
console.log('\n========== 相同 website (Tool) ==========');
const tSites = {};
for (const t of tools) {
  if (t.website) {
    const key = t.website.replace(/\/$/, '').toLowerCase();
    if (!tSites[key]) tSites[key] = [];
    tSites[key].push(t);
  }
}
for (const [url, items] of Object.entries(tSites)) {
  if (items.length > 1) console.log(`  ${url}: ${items.map(i => i.name).join(', ')}`);
}

// Same vendor + similar name within agent
console.log('\n========== 同厂商+相似名称 (Agent) ==========');
for (let i = 0; i < agents.length; i++) {
  for (let j = i+1; j < agents.length; j++) {
    if (agents[i].vendor === agents[j].vendor) {
      const c1 = agents[i].name.toLowerCase().replace(/[\s\-_.]/g, '');
      const c2 = agents[j].name.toLowerCase().replace(/[\s\-_.]/g, '');
      if (c1 === c2 || (c1.length > 4 && c2.includes(c1)) || (c2.length > 4 && c1.includes(c2))) {
        console.log(`  ${agents[i].name} vs ${agents[j].name} (vendor: ${agents[i].vendor})`);
      }
    }
  }
}

// Same vendor + similar name within tool
console.log('\n========== 同厂商+相似名称 (Tool) ==========');
for (let i = 0; i < tools.length; i++) {
  for (let j = i+1; j < tools.length; j++) {
    if (tools[i].vendor === tools[j].vendor) {
      const c1 = tools[i].name.toLowerCase().replace(/[\s\-_.]/g, '');
      const c2 = tools[j].name.toLowerCase().replace(/[\s\-_.]/g, '');
      if (c1 === c2 || (c1.length > 4 && c2.includes(c1)) || (c2.length > 4 && c1.includes(c2))) {
        console.log(`  ${tools[i].name} vs ${tools[j].name} (vendor: ${tools[i].vendor})`);
      }
    }
  }
}

conn.release();
await pool.end();
