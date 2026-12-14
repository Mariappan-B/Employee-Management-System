import pool from '../config/db.js';

export const SETTING_KEYS = Object.freeze({
  REGISTRATION_ENABLED: 'registration_enabled',
  EMPLOYEE_VISIBILITY: 'employee_visibility'
});

export const EMPLOYEE_VISIBILITY = Object.freeze({
  OWN: 'own',
  ALL: 'all'
});

const DEFAULTS = Object.freeze({
  [SETTING_KEYS.REGISTRATION_ENABLED]: 'true',
  [SETTING_KEYS.EMPLOYEE_VISIBILITY]: EMPLOYEE_VISIBILITY.OWN
});

export async function getSettingsMap() {
  const [rows] = await pool.execute('SELECT setting_key, setting_value FROM system_settings');
  const map = { ...DEFAULTS };
  for (const row of rows) {
    if (Object.prototype.hasOwnProperty.call(DEFAULTS, row.setting_key)) {
      map[row.setting_key] = row.setting_value;
    }
  }
  return map;
}

export async function getSetting(key) {
  const [rows] = await pool.execute(
    'SELECT setting_value FROM system_settings WHERE setting_key = ? LIMIT 1',
    [key]
  );
  return rows.length ? rows[0].setting_value : DEFAULTS[key];
}

export async function isRegistrationEnabled() {
  return (await getSetting(SETTING_KEYS.REGISTRATION_ENABLED)) === 'true';
}

/**
 * Controls which employee records a USER may read.
 *  - "own": only the employee record linked to their account
 *  - "all": every employee record, read-only
 * ADMINs always see every record.
 */
export async function getEmployeeVisibility() {
  const value = await getSetting(SETTING_KEYS.EMPLOYEE_VISIBILITY);
  return value === EMPLOYEE_VISIBILITY.ALL ? EMPLOYEE_VISIBILITY.ALL : EMPLOYEE_VISIBILITY.OWN;
}

export async function upsertSettings(updates, executor = pool, updatedBy = null) {
  for (const [key, value] of Object.entries(updates)) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULTS, key)) continue;
    await executor.execute(
      `INSERT INTO system_settings (setting_key, setting_value, updated_by)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
      [key, String(value), updatedBy]
    );
  }
}
