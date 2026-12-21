import { Router } from 'express';
import { optionalAuth, requireAuth } from '../middleware/auth.middleware.js';
import { cancelSpontaneousPlan, createSpontaneousPlan, listSpontaneousPlans, reportSpontaneousPlan } from '../controllers/spontaneous-plans.controller.js';

const router = Router();

router.get('/', optionalAuth, listSpontaneousPlans);
router.post('/', requireAuth, createSpontaneousPlan);
router.post('/:id/cancel', requireAuth, cancelSpontaneousPlan);
router.post('/:id/report', requireAuth, reportSpontaneousPlan);

export default router;
