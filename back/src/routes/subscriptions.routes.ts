import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth.middleware.js';
import {
  cancelSubscription,
  changeSubscriptionPlan,
  getOverview,
} from '../controllers/subscriptions.controller.js';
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

router.get('/', requireAuth, getOverview);
router.post('/:groupId/cancel', requireAuth, cancelSubscription);
router.patch('/:groupId', requireAuth, changeSubscriptionPlan);

export default router;
