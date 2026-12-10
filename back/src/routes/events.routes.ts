import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { processDueSubscriptionCancellations } from '../services/subscriptions.js';
import { optionalAuth, requireAuth } from '../middleware/auth.middleware.js';
import { addFavoriteEvent, cancelCommunityEvent, createCommunityEvent, deleteCommunityEvent, enroll, getEventDetails, listEventAttendees, listFavoriteEvents, listMine, listPublic, removeFavoriteEvent, shareEventByEmail, unenroll, updateCommunityEvent } from '../controllers/events.controller.js';

const router = Router();

router.use(async (_req: Request, _res: Response, next: NextFunction) => {
  try {
    await processDueSubscriptionCancellations();
    next();
  } catch (error) {
    next(error);
  }
});

router.get('/', optionalAuth, listPublic);
router.get('/mine', requireAuth, listMine);
router.get('/favorites', requireAuth, listFavoriteEvents);
router.post('/:id/favorite', requireAuth, addFavoriteEvent);
router.delete('/:id/favorite', requireAuth, removeFavoriteEvent);
router.get('/:id/attendees', requireAuth, listEventAttendees);
router.get('/:id/details', optionalAuth, getEventDetails);
router.post('/:id/share', shareEventByEmail);
router.post('/', requireAuth, createCommunityEvent);
router.patch('/:id', requireAuth, updateCommunityEvent);
router.delete('/:id', requireAuth, deleteCommunityEvent);
router.post('/:id/cancel', requireAuth, cancelCommunityEvent);
router.post('/:id/enroll', requireAuth, enroll);
router.delete('/:id/enroll', requireAuth, unenroll);

export default router;
