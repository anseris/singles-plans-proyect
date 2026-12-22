import { creationCandidates, invite, decide, revoke, getTeam, announce, checkIn } from '../controllers/coorganizers.controller.js';
import { organizerPerformance } from '../controllers/organizer-performance.controller.js';
import { myAgenda } from '../controllers/agenda.controller.js';
import { waitlist } from '../controllers/waitlist.controller.js';
import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { processDueSubscriptionCancellations } from '../services/subscriptions.js';
import { optionalAuth, requireAuth } from '../middleware/auth.middleware.js';
import { addFavoriteEvent, cancelCommunityEvent, cancelEventOccurrence, createCommunityEvent, createEventSeries, deleteCommunityEvent, duplicateCommunityEvent, enroll, getEventDetails, listEventAttendees, listFavoriteEvents, listMine, listPendingReviews, listPublic, previewEventRecurrence, removeFavoriteEvent, shareEventByEmail, unenroll, updateCommunityEvent, updateEventSeries } from '../controllers/events.controller.js';
import { getEventReviews, replyToEventReview, upsertEventReview } from '../controllers/reviews.controller.js';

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
router.get('/coorganizer-candidates', requireAuth, creationCandidates);
router.get('/mine/agenda', requireAuth, myAgenda);
router.get('/mine/performance', requireAuth, organizerPerformance);
router.get('/mine', requireAuth, listMine);
router.get('/favorites', requireAuth, listFavoriteEvents);
router.get('/pending-reviews', requireAuth, listPendingReviews);
router.post('/recurrence/preview', requireAuth, previewEventRecurrence);
router.post('/series', requireAuth, createEventSeries);
router.post('/:id/favorite', requireAuth, addFavoriteEvent);
router.delete('/:id/favorite', requireAuth, removeFavoriteEvent);
router.post('/:id/announcements', requireAuth, announce);
router.get('/:id/coorganizers', requireAuth, getTeam);
router.post('/:id/coorganizers/:userId', requireAuth, invite);
router.post('/:id/coorganizers/:invitationId/decision', requireAuth, decide);
router.delete('/:id/coorganizers/:invitationId', requireAuth, revoke);
router.patch('/:id/attendees/:userId', requireAuth, checkIn);
router.delete('/:id/attendees/:userId', requireAuth, unenroll);
router.get('/:id/attendees', requireAuth, listEventAttendees);
router.get('/:id/reviews', optionalAuth, getEventReviews);
router.post('/:id/reviews', requireAuth, upsertEventReview);
router.post('/:id/reviews/:reviewId/reply', requireAuth, replyToEventReview);
router.get('/:id/details', optionalAuth, getEventDetails);
router.post('/:id/share', shareEventByEmail);
router.post('/', requireAuth, createCommunityEvent);
router.post('/:id/duplicate', requireAuth, duplicateCommunityEvent);
router.patch('/:id/series', requireAuth, updateEventSeries);
router.patch('/:id', requireAuth, updateCommunityEvent);
router.delete('/:id', requireAuth, deleteCommunityEvent);
router.post('/:id/cancel', requireAuth, cancelCommunityEvent);
router.post('/:id/cancel-occurrence', requireAuth, cancelEventOccurrence);
router.post('/:id/enroll', requireAuth, enroll);
router.delete('/:id/enroll', requireAuth, unenroll);

router.get('/:id/waitlist', optionalAuth, waitlist('events'));
router.post('/:id/waitlist', requireAuth, waitlist('events'));
router.delete('/:id/waitlist', requireAuth, waitlist('events'));

export default router;
