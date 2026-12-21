import { Router } from 'express';
import {
  changePassword,
  currentUser,
  deactivateAccount,
  deleteAccount,
  login,
  reactivateAccount,
  register,
  requestPasswordReset,
  resetPassword,
  updateProfile,
  updatePreferences,
} from '../controllers/auth.controller.js';
import { oauthCallback, startOAuth } from '../controllers/oauth.controller.js';
import { activeAccount, requireAuth, type AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { User } from '../models/user.model.js';
import { preferences, savePreferences, validPreferences } from '../services/notification-preferences.js';
import { uploadAvatar } from '../middleware/upload.middleware.js';

const router = Router();

router.post('/register', register);
router.post('/login', login);
router.post('/password/forgot', requestPasswordReset);
router.post('/password/reset', resetPassword);
router.get('/oauth/:provider', startOAuth);
router.get('/oauth/:provider/callback', oauthCallback);
router.post('/oauth/:provider/callback', oauthCallback);
router.get('/me', requireAuth, currentUser);
router.get('/me/notifications', requireAuth, activeAccount, async (req: AuthenticatedRequest, res) => {
  const user = await User.findById(req.auth!.userId).select('timezone notifications').lean();
  res.json(preferences(user));
});
router.patch('/me/notifications', requireAuth, activeAccount, async (req: AuthenticatedRequest, res) => {
  if (!validPreferences(req.body)) {
    return res.status(400).json({ message: 'Revisa los canales, el día y las horas de los avisos.' });
  }
  const result = await savePreferences(req.auth!.userId, req.body);
  if (!result) return res.sendStatus(401);
  res.json(result);
});
router.patch('/me', requireAuth, uploadAvatar, updateProfile);
router.patch('/me/preferences', requireAuth, updatePreferences);
router.post('/me/deactivate', requireAuth, deactivateAccount);
router.post('/me/reactivate', requireAuth, reactivateAccount);
router.delete('/me', requireAuth, deleteAccount);
router.post('/password/change', requireAuth, changePassword);

export default router;
