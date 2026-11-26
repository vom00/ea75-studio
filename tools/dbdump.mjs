// Read-only dump of a COPY of the stock settings database.
// Usage: node dbdump.mjs <copy.db> [table ...]
import { DatabaseSync } from 'node:sqlite';

const [file, ...only] = process.argv.slice(2);
const db = new DatabaseSync(file, { readOnly: true });
const tables = db.prepare(`SELECT name, sql FROM sqlite_master WHERE type='table' ORDER BY name`).all();
for (const t of tables) {
  if (only.length && !only.includes(t.name)) continue;
  const rows = db.prepare(`SELECT * FROM "${t.name}"`).all();
  console.log(`\n== ${t.name} (${rows.length} rows)\n   ${t.sql.replace(/\s+/g, ' ')}`);
  if (only.length) for (const r of rows) console.log('   ' + JSON.stringify(r));
}
