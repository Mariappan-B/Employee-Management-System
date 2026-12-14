import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { withTransaction } from '../src/config/db.js';
import pool from '../src/config/db.js';
import { AUDIT_ACTIONS, recordAudit } from '../src/services/audit.service.js';
import { hashPassword, validatePasswordStrength } from '../src/utils/password.js';
import { EMAIL_REGEX } from '../src/utils/validation.js';
import { emitKeypressEvents } from 'node:readline';
function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!argument.startsWith('--')) continue;
    const [key, inlineValue] = argument.slice(2).split('=');
    if (['password-stdin', 'allow-additional', 'help'].includes(key)) {
      options[key] = true;
      continue;
    }
    options[key] = inlineValue !== undefined ? inlineValue : argv[index + 1];
    if (inlineValue === undefined) index += 1;
  }
  return options;
}

async function promptVisible(question, { allowEmpty = false } = {}) {
  if (!input.isTTY) {
    if (allowEmpty) return '';
    throw new Error('Interactive input is not available. Pass --email, --name and --password-stdin or set ADMIN_* variables.');
  }
  const rl = readline.createInterface({ input, output });
  try {
    const answer = (await rl.question(question)).trim();
    if (!answer && !allowEmpty) throw new Error('A value is required.');
    return answer;
  } finally {
    rl.close();
  }
}

async function promptHidden(question) {
  if (!input.isTTY) {
    throw new Error('Cannot prompt for a password without a TTY. Use --password-stdin or ADMIN_PASSWORD.');
  }

 emitKeypressEvents(input);
  input.resume();
  input.setRawMode(true);
  input.setEncoding('utf8');
  output.write(question);

  return new Promise((resolve, reject) => {
    let value = '';
    let settled = false;

    function cleanup() {
      if (settled) return;
      settled = true;
      input.removeListener('keypress', onKeypress);
      input.setRawMode(false);
      input.pause();
      output.write('\n');
    }

    function onKeypress(character, key = {}) {
      if (key.ctrl && key.name === 'c') {
        cleanup();
        reject(new Error('Cancelled.'));
        return;
      }
      if (key.name === 'return' || key.name === 'enter') {
        cleanup();
        resolve(value);
        return;
      }
      if (key.name === 'backspace') {
        if (value.length) {
          value = value.slice(0, -1);
          output.write('\b \b');
        }
        return;
      }
      if (character && !key.ctrl && !key.meta) {
        value += character;
        output.write('*');
      }
    }

    input.on('keypress', onKeypress);
  });
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of input) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '');
}

async function ensureMigrated() {
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS total FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'role'`
  );
  if (Number(rows[0].total) === 0) {
    throw new Error('The users table has no role column. Run "npm run migrate" first.');
  }
}

function printHelp() {
  console.log(`Create or promote the initial administrator.

Usage:
  npm run bootstrap:admin -- --email admin@example.com
  npm run bootstrap:admin -- --email admin@example.com --name "Site Admin" --password-stdin

Options:
  --email <address>     Administrator email (or ADMIN_EMAIL)
  --name <name>         Display name (or ADMIN_NAME)
  --password-stdin      Read the password from standard input
  --allow-additional    Required when an active administrator already exists
  --help                Show this help

The password can also be supplied through the ADMIN_PASSWORD environment
variable. Passwords are hashed with bcrypt and are never printed or stored in
plaintext. When promoting an existing account without a password, the existing
password is kept.`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    printHelp();
    process.exit(0);
  }

  await ensureMigrated();

  const email = String(
    options.email || process.env.ADMIN_EMAIL || (await promptVisible('Administrator email: '))
  )
    .trim()
    .toLowerCase();

  if (!EMAIL_REGEX.test(email) || email.length > 190) {
    throw new Error('Enter a valid administrator email address.');
  }

  const [existingRows] = await pool.execute(
    'SELECT id, name, role, status FROM users WHERE email = ? LIMIT 1',
    [email]
  );
  const existing = existingRows[0] || null;

  if (existing && existing.role === 'ADMIN' && existing.status === 'ACTIVE') {
    console.log(`An active administrator already exists for ${email}. No changes were made.`);
    process.exit(0);
  }

  const [activeAdmins] = await pool.execute(
    "SELECT id FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE'"
  );

  if (activeAdmins.length > 0 && !options['allow-additional']) {
    console.error(
      'An active administrator already exists. Re-run with --allow-additional if you intentionally want to create or promote another administrator.'
    );
    process.exit(1);
  }

  const defaultName = existing?.name || process.env.ADMIN_NAME || '';
  let name = String(options.name || defaultName).trim();
  if (!name) {
    name = await promptVisible('Administrator display name: ');
  }
  if (name.length < 2 || name.length > 100) {
    throw new Error('Administrator name must be between 2 and 100 characters.');
  }

  let password = null;
  if (options['password-stdin']) {
    password = await readStdin();
  } else if (process.env.ADMIN_PASSWORD) {
    password = process.env.ADMIN_PASSWORD;
  } else if (!existing) {
    password = await promptHidden('Administrator password: ');
  } else {
    const setPassword = await promptVisible(
      'Existing account found. Set a new password? (y/N): ',
      { allowEmpty: true }
    );
    if (setPassword.toLowerCase() === 'y' || setPassword.toLowerCase() === 'yes') {
      password = await promptHidden('New administrator password: ');
    }
  }

  if (password !== null) {
    const issues = validatePasswordStrength(password, { email, name });
    if (issues.length) {
      throw new Error(`Password does not meet the policy: ${issues.join(' ')}`);
    }
  }

  const passwordHash = password === null ? null : await hashPassword(password);

  await withTransaction(async connection => {
    if (existing) {
      const assignments = ["role = 'ADMIN'", "status = 'ACTIVE'", 'failed_login_attempts = 0', 'locked_until = NULL'];
      const params = [];
      if (passwordHash) {
        assignments.push('password_hash = ?', 'password_changed_at = NOW()', 'token_version = token_version + 1');
        params.push(passwordHash);
      }
      params.push(existing.id);
      await connection.execute(
        `UPDATE users SET ${assignments.join(', ')} WHERE id = ?`,
        params
      );

      await recordAudit(
        {
          actorUserId: null,
          action: AUDIT_ACTIONS.USER_BOOTSTRAPPED,
          resourceType: 'user',
          resourceId: existing.id,
          metadata: { mode: 'promoted', passwordReset: Boolean(passwordHash) }
        },
        connection
      );
    } else {
      const [result] = await connection.execute(
        `INSERT INTO users (name, email, password_hash, role, status)
         VALUES (?, ?, ?, 'ADMIN', 'ACTIVE')`,
        [name, email, passwordHash]
      );

      await recordAudit(
        {
          actorUserId: null,
          action: AUDIT_ACTIONS.USER_BOOTSTRAPPED,
          resourceType: 'user',
          resourceId: result.insertId,
          metadata: { mode: 'created' }
        },
        connection
      );
    }
  });

  console.log(
    `Administrator ready: ${email} (role ADMIN, status ACTIVE). The password was not displayed.`
  );
}

try {
  await main();
  await pool.end();
  process.exit(0);
} catch (error) {
  console.error(`Bootstrap failed: ${error.message}`);
  await pool.end().catch(() => {});
  process.exit(1);
}
