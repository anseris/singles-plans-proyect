import { Router } from 'express';
import { createTripBooking } from '../controllers/trip-bookings.controller.js';
import { getPublicTrip, listPublicTrips } from '../controllers/trips.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';

const router = Router();

router.get('/', listPublicTrips);
router.post('/:id/bookings', requireAuth, createTripBooking);
router.get('/:id', getPublicTrip);

export default router;
