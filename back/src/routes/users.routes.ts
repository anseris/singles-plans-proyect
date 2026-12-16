import { requestFollow, decideFollow, listFollows, removeFollow } from '../controllers/follows.controller.js';
import { Router } from 'express';
import { blockUser, getPublicUser, reportUser, unblockUser } from '../controllers/users.controller.js';
import { optionalAuth, requireAuth } from '../middleware/auth.middleware.js';

const router = Router();

router.get('/follows', requireAuth, listFollows);
router.delete('/follows/:id', requireAuth, removeFollow);
router.get('/:id', optionalAuth, getPublicUser);
router.post('/:id/block', requireAuth, blockUser);
router.delete('/:id/block', requireAuth, unblockUser);
router.post('/:id/report', requireAuth, reportUser);

router.post('/:id/follow', requireAuth, requestFollow);
router.post('/follow-requests/:id', requireAuth, decideFollow);

export default router;
