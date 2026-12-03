import { Router } from 'express';
import { blockUser, getPublicUser, reportUser, unblockUser } from '../controllers/users.controller.js';
import { optionalAuth, requireAuth } from '../middleware/auth.middleware.js';

const router = Router();

router.get('/:id', optionalAuth, getPublicUser);
router.post('/:id/block', requireAuth, blockUser);
router.delete('/:id/block', requireAuth, unblockUser);
router.post('/:id/report', requireAuth, reportUser);

export default router;
