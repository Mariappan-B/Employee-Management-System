import { Router } from 'express';
import { body } from 'express-validator';
import { withTransaction } from '../config/db.js';
import { authenticate, requireAdmin } from '../middleware/authenticate.js';
import { handleValidation } from '../middleware/validate.js';
import { AUDIT_ACTIONS, recordAudit } from '../services/audit.service.js';
import {
  EMPLOYEE_VISIBILITY,
  getSettingsMap,
  SETTING_KEYS,
  upsertSettings
} from '../services/settings.service.js';
import { ApiError } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';

const router = Router();
router.use(authenticate, requireAdmin);

function presentSettings(map) {
  return {
    registrationEnabled: map[SETTING_KEYS.REGISTRATION_ENABLED] === 'true',
    employeeVisibility: map[SETTING_KEYS.EMPLOYEE_VISIBILITY]
  };
}

router.get('/', async (req, res, next) => {
  try {
    const settings = await getSettingsMap();
    return sendSuccess(res, { settings: presentSettings(settings) });
  } catch (error) {
    return next(error);
  }
});

router.put(
  '/',
  [
    body('registrationEnabled').optional().isBoolean().withMessage('registrationEnabled must be true or false.'),
    body('employeeVisibility')
      .optional()
      .isIn([EMPLOYEE_VISIBILITY.OWN, EMPLOYEE_VISIBILITY.ALL])
      .withMessage('employeeVisibility must be "own" or "all".')
  ],
  handleValidation,
  async (req, res, next) => {
    try {
      const updates = {};
      if (req.body.registrationEnabled !== undefined) {
        updates[SETTING_KEYS.REGISTRATION_ENABLED] = String(req.body.registrationEnabled) === 'true';
      }
      if (req.body.employeeVisibility !== undefined) {
        updates[SETTING_KEYS.EMPLOYEE_VISIBILITY] = req.body.employeeVisibility;
      }

      if (!Object.keys(updates).length) {
        throw ApiError.badRequest('Provide at least one setting to update.');
      }

      await withTransaction(async connection => {
        await upsertSettings(updates, connection, req.user.id);
        await recordAudit(
          {
            actorUserId: req.user.id,
            action: AUDIT_ACTIONS.SETTINGS_UPDATED,
            resourceType: 'settings',
            resourceId: 'system',
            metadata: { changedSettings: Object.keys(updates) },
            req
          },
          connection
        );
      });

      const settings = await getSettingsMap();
      return sendSuccess(res, { settings: presentSettings(settings) }, { message: 'Settings updated successfully.' });
    } catch (error) {
      return next(error);
    }
  }
);

export default router;
