import { waitlist } from '../controllers/waitlist.controller.js';
import { Router } from 'express';
import { cancelMyBooking, createTripBooking, myBookings } from '../controllers/trip-bookings.controller.js';
import { downloadMyDocument, listReservations, reservationPanel } from '../controllers/trip-traveler.controller.js';
import { addFavoriteTrip, getPublicTrip, listFavoriteTrips, listPublicTrips, removeFavoriteTrip, shareTripByEmail } from '../controllers/trips.controller.js';
import { optionalAuth, requireAuth } from '../middleware/auth.middleware.js';

const router = Router();

router.get('/', listPublicTrips);
router.get('/favorites', requireAuth, listFavoriteTrips);
router.get('/mine/bookings', requireAuth, myBookings);
router.get('/mine/reservations', requireAuth, listReservations);
router.get('/mine/reservations/:id', requireAuth, reservationPanel);
router.get('/mine/reservations/:id/documents/:documentId', requireAuth, downloadMyDocument);
router.post('/:id/bookings/cancel', requireAuth, cancelMyBooking);
router.post('/:id/bookings', requireAuth, createTripBooking);
router.post('/:id/favorite', requireAuth, addFavoriteTrip);
router.delete('/:id/favorite', requireAuth, removeFavoriteTrip);
router.post('/:id/share', shareTripByEmail);
router.get('/:id', getPublicTrip);

router.get('/:id/waitlist', optionalAuth, waitlist('trips'));
router.post('/:id/waitlist', requireAuth, waitlist('trips'));
router.delete('/:id/waitlist', requireAuth, waitlist('trips'));

export default router;
