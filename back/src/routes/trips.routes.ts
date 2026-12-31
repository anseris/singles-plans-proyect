import { reservationCopy } from '../controllers/reservation-copy.controller.js';
import { messageAction } from '../controllers/message-actions.controller.js';
import { tripThread, tripChat, sendTripMessage } from '../controllers/trip-chat.controller.js';
import { waitlist } from '../controllers/waitlist.controller.js';
import { toggleTask } from '../controllers/trip-tasks.controller.js';
import { Router } from 'express';
import { cancelMyBooking, contactOrganizer, createTripBooking, myBookings } from '../controllers/trip-bookings.controller.js';
import { downloadMyDocument, listReservations, reservationPanel } from '../controllers/trip-traveler.controller.js';
import { addFavoriteTrip, getPublicTrip, listMyTrips, listFavoriteTrips, listPublicTrips, removeFavoriteTrip, shareTripByEmail } from '../controllers/trips.controller.js';
import { expressTripInterest, listMyTripInterests, listRecommendedTrips, removeTripInterest } from '../controllers/trip-recommendations.controller.js';
import { activeAccount, optionalAuth, requireAuth } from '../middleware/auth.middleware.js';

const router = Router();

router.get('/', listPublicTrips);
router.get('/favorites', requireAuth, listFavoriteTrips);
router.get('/recommended', requireAuth, listRecommendedTrips);
router.get('/interests', requireAuth, listMyTripInterests);
router.get('/mine/trips', requireAuth, listMyTrips);
router.get('/mine/bookings', requireAuth, myBookings);
router.get('/mine/reservations', requireAuth, listReservations);
router.get('/mine/reservations/:id/details', requireAuth, activeAccount, reservationCopy('details'));
router.get('/mine/reservations/:id/pdf', requireAuth, activeAccount, reservationCopy('pdf'));
router.post('/mine/reservations/:id/email', requireAuth, activeAccount, reservationCopy('email'));
router.get('/mine/reservations/:id', requireAuth, reservationPanel);
router.patch('/mine/reservations/:id/tasks/:taskId', requireAuth, toggleTask);
router.get('/mine/reservations/:id/documents/:documentId', requireAuth, downloadMyDocument);
router.get('/:id/chat/thread', requireAuth, activeAccount, tripThread);
router.post('/:id/chat/thread', requireAuth, activeAccount, sendTripMessage);
router.patch('/:id/chat/thread/messages/:messageId/reaction', requireAuth, activeAccount, messageAction('trips'));
router.delete('/:id/chat/thread/messages/:messageId', requireAuth, activeAccount, messageAction('trips'));
router.get('/:id/chat', requireAuth, activeAccount, tripChat);
router.post('/:id/contact', requireAuth, activeAccount, contactOrganizer);
router.post('/:id/chat', requireAuth, activeAccount, sendTripMessage);
router.post('/:id/bookings/cancel', requireAuth, cancelMyBooking);
router.post('/:id/bookings', requireAuth, createTripBooking);
router.post('/:id/favorite', requireAuth, addFavoriteTrip);
router.delete('/:id/favorite', requireAuth, removeFavoriteTrip);
router.post('/:id/interest', requireAuth, expressTripInterest);
router.delete('/:id/interest', requireAuth, removeTripInterest);
router.post('/:id/share', shareTripByEmail);
router.get('/:id', getPublicTrip);

router.get('/:id/waitlist', optionalAuth, waitlist('trips'));
router.post('/:id/waitlist', requireAuth, waitlist('trips'));
router.delete('/:id/waitlist', requireAuth, waitlist('trips'));

export default router;
