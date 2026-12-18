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
import { requireAuth } from '../middleware/auth.middleware.js';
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
router.patch('/me', requireAuth, uploadAvatar, updateProfile);
router.patch('/me/preferences', requireAuth, updatePreferences);
router.post('/me/deactivate', requireAuth, deactivateAccount);
router.post('/me/reactivate', requireAuth, reactivateAccount);
router.delete('/me', requireAuth, deleteAccount);
router.post('/password/change', requireAuth, changePassword);

export default router;
