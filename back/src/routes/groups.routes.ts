import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { activeAccount, optionalAuth, requireAuth } from '../middleware/auth.middleware.js';
import { activateGroup, cancelGroup, createGroup, deleteGroup, getGroupDetails, getPlanSettings, joinGroup, leaveGroup, listAll, listInterests, listMine, updateGroup } from '../controllers/groups.controller.js';
import { getGroupReviews } from '../controllers/reviews.controller.js';
import { processDueSubscriptionCancellations } from '../services/subscriptions.js';

const router = Router();
router.use(async (_req: Request, _res: Response, next: NextFunction) => {
  try {
    await processDueSubscriptionCancellations();
    next();
  } catch (error) {
    next(error);
  }
});
router.get('/', listAll);
router.get('/plans', getPlanSettings);
router.get('/:id/reviews', optionalAuth, getGroupReviews);
router.get('/:id/details', optionalAuth, getGroupDetails);
router.get('/mine', requireAuth, listMine);
router.get('/interests', requireAuth, listInterests);
router.post('/:id/join', requireAuth, joinGroup);
router.post('/:id/leave', requireAuth, leaveGroup);
router.post('/:id/activate', requireAuth, activeAccount, activateGroup);
router.post('/:id/cancel', requireAuth, cancelGroup);
router.post('/', requireAuth, createGroup);
router.patch('/:id', requireAuth, updateGroup);
router.delete('/:id', requireAuth, deleteGroup);

export default router;
