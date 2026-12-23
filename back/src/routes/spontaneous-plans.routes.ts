import { Router } from 'express';
import { activeAccount, optionalAuth, requireAuth } from '../middleware/auth.middleware.js';
import {
  cancelSpontaneousPlan,
  createSpontaneousPlan,
  enrollSpontaneousPlan,
  getSpontaneousPlan,
  leaveSpontaneousPlan,
  listSpontaneousPlans,
  reportSpontaneousPlan,
} from '../controllers/spontaneous-plans.controller.js';

const router = Router();

router.get('/', optionalAuth, listSpontaneousPlans);
router.get('/:id', optionalAuth, getSpontaneousPlan);
router.post('/', requireAuth, activeAccount, createSpontaneousPlan);
router.post('/:id/enroll', requireAuth, activeAccount, enrollSpontaneousPlan);
router.delete('/:id/enroll', requireAuth, activeAccount, leaveSpontaneousPlan);
router.post('/:id/cancel', requireAuth, cancelSpontaneousPlan);
router.post('/:id/report', requireAuth, activeAccount, reportSpontaneousPlan);

export default router;
