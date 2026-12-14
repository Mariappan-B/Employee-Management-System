-- Migration 001: role-based access control, account security and audit logging.
--
-- Safe to run on an existing installation: every step is guarded through
-- information_schema and no table, column or row is dropped. The statements are
-- idempotent so a partially applied migration can simply be re-run.
--
-- Apply with: npm run migrate
-- (or: mysql -u root -p < database/migrations/001_rbac_and_security.sql)

SET @schema_name := DATABASE();

-- ---------------------------------------------------------------- users.role
SET @exists := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'users' AND COLUMN_NAME = 'role');
SET @ddl := IF(@exists = 0,
  'ALTER TABLE users ADD COLUMN role ENUM(''ADMIN'',''USER'') NOT NULL DEFAULT ''USER'' AFTER password_hash',
  'SELECT 1');
PREPARE migrate_stmt FROM @ddl; EXECUTE migrate_stmt; DEALLOCATE PREPARE migrate_stmt;

-- -------------------------------------------------------------- users.status
SET @exists := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'users' AND COLUMN_NAME = 'status');
SET @ddl := IF(@exists = 0,
  'ALTER TABLE users ADD COLUMN status ENUM(''ACTIVE'',''INACTIVE'',''LOCKED'') NOT NULL DEFAULT ''ACTIVE'' AFTER role',
  'SELECT 1');
PREPARE migrate_stmt FROM @ddl; EXECUTE migrate_stmt; DEALLOCATE PREPARE migrate_stmt;

-- ------------------------------------------------ users.failed_login_attempts
SET @exists := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'users' AND COLUMN_NAME = 'failed_login_attempts');
SET @ddl := IF(@exists = 0,
  'ALTER TABLE users ADD COLUMN failed_login_attempts INT UNSIGNED NOT NULL DEFAULT 0 AFTER status',
  'SELECT 1');
PREPARE migrate_stmt FROM @ddl; EXECUTE migrate_stmt; DEALLOCATE PREPARE migrate_stmt;

-- -------------------------------------------------------- users.locked_until
SET @exists := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'users' AND COLUMN_NAME = 'locked_until');
SET @ddl := IF(@exists = 0,
  'ALTER TABLE users ADD COLUMN locked_until DATETIME NULL AFTER failed_login_attempts',
  'SELECT 1');
PREPARE migrate_stmt FROM @ddl; EXECUTE migrate_stmt; DEALLOCATE PREPARE migrate_stmt;

-- -------------------------------------------------------- users.last_login_at
SET @exists := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'users' AND COLUMN_NAME = 'last_login_at');
SET @ddl := IF(@exists = 0,
  'ALTER TABLE users ADD COLUMN last_login_at DATETIME NULL AFTER locked_until',
  'SELECT 1');
PREPARE migrate_stmt FROM @ddl; EXECUTE migrate_stmt; DEALLOCATE PREPARE migrate_stmt;

-- -------------------------------------------------- users.last_failed_login_at
SET @exists := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'users' AND COLUMN_NAME = 'last_failed_login_at');
SET @ddl := IF(@exists = 0,
  'ALTER TABLE users ADD COLUMN last_failed_login_at DATETIME NULL AFTER last_login_at',
  'SELECT 1');
PREPARE migrate_stmt FROM @ddl; EXECUTE migrate_stmt; DEALLOCATE PREPARE migrate_stmt;

-- ---------------------------------------------------- users.password_changed_at
SET @exists := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'users' AND COLUMN_NAME = 'password_changed_at');
SET @ddl := IF(@exists = 0,
  'ALTER TABLE users ADD COLUMN password_changed_at DATETIME NULL AFTER last_failed_login_at',
  'SELECT 1');
PREPARE migrate_stmt FROM @ddl; EXECUTE migrate_stmt; DEALLOCATE PREPARE migrate_stmt;

-- ----------------------------------------------- users.password_reset_token_hash
SET @exists := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'users' AND COLUMN_NAME = 'password_reset_token_hash');
SET @ddl := IF(@exists = 0,
  'ALTER TABLE users ADD COLUMN password_reset_token_hash CHAR(64) NULL AFTER password_changed_at',
  'SELECT 1');
PREPARE migrate_stmt FROM @ddl; EXECUTE migrate_stmt; DEALLOCATE PREPARE migrate_stmt;

-- --------------------------------------------- users.password_reset_expires_at
SET @exists := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'users' AND COLUMN_NAME = 'password_reset_expires_at');
SET @ddl := IF(@exists = 0,
  'ALTER TABLE users ADD COLUMN password_reset_expires_at DATETIME NULL AFTER password_reset_token_hash',
  'SELECT 1');
PREPARE migrate_stmt FROM @ddl; EXECUTE migrate_stmt; DEALLOCATE PREPARE migrate_stmt;

-- ------------------------------------------------------- users.token_version
SET @exists := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'users' AND COLUMN_NAME = 'token_version');
SET @ddl := IF(@exists = 0,
  'ALTER TABLE users ADD COLUMN token_version INT UNSIGNED NOT NULL DEFAULT 0 AFTER password_reset_expires_at',
  'SELECT 1');
PREPARE migrate_stmt FROM @ddl; EXECUTE migrate_stmt; DEALLOCATE PREPARE migrate_stmt;

-- ------------------------------------------------------------- users indexes
SET @exists := (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'users' AND INDEX_NAME = 'uq_users_email');
SET @ddl := IF(@exists = 0, 'ALTER TABLE users ADD UNIQUE INDEX uq_users_email (email)', 'SELECT 1');
PREPARE migrate_stmt FROM @ddl; EXECUTE migrate_stmt; DEALLOCATE PREPARE migrate_stmt;

SET @exists := (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'users' AND INDEX_NAME = 'idx_users_role');
SET @ddl := IF(@exists = 0, 'ALTER TABLE users ADD INDEX idx_users_role (role)', 'SELECT 1');
PREPARE migrate_stmt FROM @ddl; EXECUTE migrate_stmt; DEALLOCATE PREPARE migrate_stmt;

SET @exists := (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'users' AND INDEX_NAME = 'idx_users_status');
SET @ddl := IF(@exists = 0, 'ALTER TABLE users ADD INDEX idx_users_status (status)', 'SELECT 1');
PREPARE migrate_stmt FROM @ddl; EXECUTE migrate_stmt; DEALLOCATE PREPARE migrate_stmt;

SET @exists := (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'users' AND INDEX_NAME = 'idx_users_reset_token');
SET @ddl := IF(@exists = 0, 'ALTER TABLE users ADD INDEX idx_users_reset_token (password_reset_token_hash)', 'SELECT 1');
PREPARE migrate_stmt FROM @ddl; EXECUTE migrate_stmt; DEALLOCATE PREPARE migrate_stmt;

-- ----------------------------------------------------- employees.user_id link
SET @exists := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'employees' AND COLUMN_NAME = 'user_id');
SET @ddl := IF(@exists = 0,
  'ALTER TABLE employees ADD COLUMN user_id BIGINT UNSIGNED NULL AFTER email',
  'SELECT 1');
PREPARE migrate_stmt FROM @ddl; EXECUTE migrate_stmt; DEALLOCATE PREPARE migrate_stmt;

SET @exists := (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'employees' AND INDEX_NAME = 'uq_employees_user');
SET @ddl := IF(@exists = 0, 'ALTER TABLE employees ADD UNIQUE INDEX uq_employees_user (user_id)', 'SELECT 1');
PREPARE migrate_stmt FROM @ddl; EXECUTE migrate_stmt; DEALLOCATE PREPARE migrate_stmt;

SET @exists := (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA = @schema_name AND TABLE_NAME = 'employees' AND CONSTRAINT_NAME = 'fk_employees_user');
SET @ddl := IF(@exists = 0,
  'ALTER TABLE employees ADD CONSTRAINT fk_employees_user FOREIGN KEY (user_id) REFERENCES users (id) ON UPDATE CASCADE ON DELETE SET NULL',
  'SELECT 1');
PREPARE migrate_stmt FROM @ddl; EXECUTE migrate_stmt; DEALLOCATE PREPARE migrate_stmt;

-- Link existing employee records to accounts that share the same email. This
-- preserves access for existing users without deleting or modifying records.
UPDATE employees e
JOIN users u ON LOWER(u.email) = LOWER(e.email)
SET e.user_id = u.id
WHERE e.user_id IS NULL;

-- -------------------------------------------------------------- audit_logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actor_user_id BIGINT UNSIGNED NULL,
  action VARCHAR(64) NOT NULL,
  resource_type VARCHAR(64) NULL,
  resource_id VARCHAR(64) NULL,
  ip_address VARCHAR(45) NULL,
  user_agent VARCHAR(255) NULL,
  metadata JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_audit_actor (actor_user_id),
  KEY idx_audit_action (action),
  KEY idx_audit_created (created_at),
  KEY idx_audit_resource (resource_type, resource_id)
) ENGINE=InnoDB;

SET @exists := (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA = @schema_name AND TABLE_NAME = 'audit_logs' AND CONSTRAINT_NAME = 'fk_audit_actor');
SET @ddl := IF(@exists = 0,
  'ALTER TABLE audit_logs ADD CONSTRAINT fk_audit_actor FOREIGN KEY (actor_user_id) REFERENCES users (id) ON UPDATE CASCADE ON DELETE SET NULL',
  'SELECT 1');
PREPARE migrate_stmt FROM @ddl; EXECUTE migrate_stmt; DEALLOCATE PREPARE migrate_stmt;

-- -------------------------------------------------------- system_settings
CREATE TABLE IF NOT EXISTS system_settings (
  setting_key VARCHAR(64) NOT NULL,
  setting_value VARCHAR(255) NOT NULL,
  updated_by BIGINT UNSIGNED NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (setting_key),
  KEY idx_settings_updated_by (updated_by)
) ENGINE=InnoDB;

SET @exists := (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA = @schema_name AND TABLE_NAME = 'system_settings' AND CONSTRAINT_NAME = 'fk_settings_updated_by');
SET @ddl := IF(@exists = 0,
  'ALTER TABLE system_settings ADD CONSTRAINT fk_settings_updated_by FOREIGN KEY (updated_by) REFERENCES users (id) ON UPDATE CASCADE ON DELETE SET NULL',
  'SELECT 1');
PREPARE migrate_stmt FROM @ddl; EXECUTE migrate_stmt; DEALLOCATE PREPARE migrate_stmt;

INSERT INTO system_settings (setting_key, setting_value) VALUES
  ('registration_enabled', 'true'),
  ('employee_visibility', 'own')
ON DUPLICATE KEY UPDATE setting_key = setting_key;
