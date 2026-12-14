import { runMigrations } from './lib/migrate.js';
import { env } from '../src/config/env.js';

try {
  const result = await runMigrations({ logger: message => console.log(message) });
  if (result.applied.length) {
    console.log(`Applied ${result.applied.length} migration(s) to "${result.database}".`);
  } else {
    console.log(`Database "${result.database}" is up to date.`);
  }
  console.log('Migration finished successfully.');
  process.exit(0);
} catch (error) {
  console.error(`Migration failed for "${env.db.name}": ${error.message}`);
  process.exit(1);
}
