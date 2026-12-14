import { Router } from 'express';
import { requireAdmin, requireAuth } from '../middleware/auth.middleware.js';
import { uploadAvatar } from '../middleware/upload.middleware.js';
import {
  createAvatarOption,
  deleteAvatarOption,
  listAdminAvatarOptions,
} from '../controllers/avatar.controller.js';
import {
  createEvent,
  createGroupInterest,
  createTrip,
  createTripCategory,
  createTripInsurance,
  archiveEvent,
  deleteEvent,
  deleteGroup,
  deleteTrip,
  deleteTripCategory,
  deleteTripInsurance,
  deleteReportedUser,
  dismissReport,
  getPlanSettings,
  listGroupInterests,
  listEvents,
  listGroups,
  listReports,
  listTripCategories,
  listTripInsurances,
  listTrips,
  listUsers,
  messageReportedUser,
  updateEvent,
  updateTrip,
  restoreEvent,
  updateTripCategory,
  updateTripInsurance,
  updatePlanSettings
} from '../controllers/admin.controller.js';

const router = Router();
router.use(requireAuth, requireAdmin);

router.get('/users', listUsers);
router.get('/groups', listGroups);
router.delete('/groups/:id', deleteGroup);
router.get('/interests', listGroupInterests);
router.post('/interests', createGroupInterest);
router.get('/avatars', listAdminAvatarOptions);
router.post('/avatars', uploadAvatar, createAvatarOption);
router.delete('/avatars/:id', deleteAvatarOption);
router.get('/plans', getPlanSettings);
router.put('/plans', updatePlanSettings);
router.post('/events', createEvent);
router.get('/events', listEvents);
router.patch('/events/:id/archive', archiveEvent);
router.patch('/events/:id/restore', restoreEvent);
router.patch('/events/:id', updateEvent);
router.delete('/events/:id', deleteEvent);
router.get('/trips', listTrips);
router.post('/trips', createTrip);
router.put('/trips/:id', updateTrip);
router.delete('/trips/:id', deleteTrip);
router.get('/trip-categories', listTripCategories);
router.post('/trip-categories', createTripCategory);
router.put('/trip-categories/:id', updateTripCategory);
router.delete('/trip-categories/:id', deleteTripCategory);
router.get('/trip-insurances', listTripInsurances);
router.post('/trip-insurances', createTripInsurance);
router.put('/trip-insurances/:id', updateTripInsurance);
router.delete('/trip-insurances/:id', deleteTripInsurance);
router.get('/reports', listReports);
router.post('/reports/:id/dismiss', dismissReport);
router.post('/reports/:id/message', messageReportedUser);
router.post('/reports/:id/delete-user', deleteReportedUser);

export default router;
