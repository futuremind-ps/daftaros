import { createApp } from './app.js';
import { openDb } from './db.js';
import { DEMO_EMAIL, DEMO_PASSWORD, ensureDemo } from './seed.js';

const port = Number(process.env.PORT ?? 4000);
const dbPath = process.env.DATABASE_PATH ?? './data/daftaros.db';

const db = openDb(dbPath);
if (process.env.SEED_DEMO !== 'false') {
  if (ensureDemo(db)) {
    console.log(`[daftaros] Demo account created: ${DEMO_EMAIL} / ${DEMO_PASSWORD} (demo only — change or disable with SEED_DEMO=false)`);
  }
}

const app = createApp(db);
app.listen(port, () => {
  console.log(`[daftaros] API listening on http://localhost:${port}  (db: ${dbPath})`);
});
