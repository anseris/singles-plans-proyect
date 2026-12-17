import { waitlist } from '../controllers/waitlist.controller.js';
import { Router } from 'express';
import { cancelMyBooking, createTripBooking, myBookings } from '../controllers/trip-bookings.controller.js';
import { downloadMyDocument, listReservations, reservationPanel } from '../controllers/trip-traveler.controller.js';
import { getPublicTrip, listPublicTrips } from '../controllers/trips.controller.js';
import { optionalAuth, requireAuth } from '../middleware/auth.middleware.js';

const router = Router();

router.get('/', listPublicTrips);
router.get('/mine/bookings', requireAuth, myBookings);
router.get('/mine/reservations', requireAuth, listReservations);
router.get('/mine/reservations/:id', requireAuth, reservationPanel);
router.get('/mine/reservations/:id/documents/:documentId', requireAuth, downloadMyDocument);
router.post('/:id/bookings/cancel', requireAuth, cancelMyBooking);
router.post('/:id/bookings', requireAuth, createTripBooking);
router.get('/:id', getPublicTrip);

router.get('/:id/waitlist', optionalAuth, waitlist('trips'));
router.post('/:id/waitlist', requireAuth, waitlist('trips'));
router.delete('/:id/waitlist', requireAuth, waitlist('trips'));

export default router;
