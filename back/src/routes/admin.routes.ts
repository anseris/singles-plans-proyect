import { listBookings, bookingDetails, updateBooking, contactBooking, addBookingDocument, removeBookingDocument, downloadBookingDocument } from '../controllers/admin-bookings.controller.js';
import { listPayments, paymentAction } from '../controllers/admin-payments.controller.js';
import { activeSupportAdmin, listTickets, updateTicket } from '../controllers/support.controller.js';
import { departureTasks } from '../controllers/trip-tasks.controller.js';
import { cohorts } from '../controllers/cohorts.controller.js';
import { Router } from 'express';
import { reportedComments, reportedPosts, reviewComment, reviewPost } from '../controllers/posts.controller.js';
import { listTripConversions } from '../controllers/trip-recommendations.controller.js';
import { requireAdmin, requireAuth } from '../middleware/auth.middleware.js';
import { uploadAvatar } from '../middleware/upload.middleware.js';
import { uploadTripDocument } from '../services/trip-documents.js';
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
  createTripSeason,
  createTripInsurance,
  archiveEvent,
  deleteEvent,
  deleteGroup,
  deleteTrip,
  deleteTripCategory,
  deleteTripSeason,
  deleteTripInsurance,
  deleteReportedUser,
  dismissReport,
  getPlanSettings,
  listGroupInterests,
  listEvents,
  listGroups,
  contactUser,
  listUsers,
  countPendingNotifications,
  listReports,
  listTripCategories,
  listTripSeasons,
  listTripInsurances,
  listTrips,
  messageReportedUser,
  updateEvent,
  updateTrip,
  restoreEvent,
  updateTripCategory,
  updateTripSeason,
  updateTripInsurance,
  updatePlanSettings
} from '../controllers/admin.controller.js';

const router = Router();
router.use(requireAuth, requireAdmin);
router.get('/cohorts', cohorts);
router.get('/support', activeSupportAdmin, listTickets(true));
router.patch('/support/:id', activeSupportAdmin, updateTicket);
router.get('/posts/reports', reportedPosts);
router.post('/posts/:id/review', reviewPost);
router.get('/post-comments/reports', reportedComments);
router.post('/posts/:id/comments/:commentId/review', reviewComment);
router.get('/users', listUsers);
router.post('/users/:id/contact', contactUser);
router.get('/payments/:kind', listPayments);
router.post('/payments/:kind/:id', paymentAction);
router.get('/notifications/count', countPendingNotifications);
router.get('/bookings', listBookings);
router.get('/bookings/:id', bookingDetails);
router.patch('/bookings/:id', updateBooking);
router.post('/bookings/:id/message', contactBooking);
router.post('/bookings/:id/documents', uploadTripDocument, addBookingDocument);
router.get('/bookings/:id/documents/:documentId', downloadBookingDocument);
router.delete('/bookings/:id/documents/:documentId', removeBookingDocument);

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
router.get('/trips/:id/checklist', departureTasks);
router.put('/trips/:id/checklist', departureTasks);
router.get('/trips/conversions', listTripConversions);
router.post('/trips', createTrip);
router.put('/trips/:id', updateTrip);
router.delete('/trips/:id', deleteTrip);
router.get('/trip-categories', listTripCategories);
router.post('/trip-categories', createTripCategory);
router.put('/trip-categories/:id', updateTripCategory);
router.delete('/trip-categories/:id', deleteTripCategory);
router.get('/trip-seasons', listTripSeasons);
router.post('/trip-seasons', createTripSeason);
router.put('/trip-seasons/:id', updateTripSeason);
router.delete('/trip-seasons/:id', deleteTripSeason);
router.get('/trip-insurances', listTripInsurances);
router.post('/trip-insurances', createTripInsurance);
router.put('/trip-insurances/:id', updateTripInsurance);
router.delete('/trip-insurances/:id', deleteTripInsurance);
router.get('/reports', listReports);
router.post('/reports/:id/dismiss', dismissReport);
router.post('/reports/:id/message', messageReportedUser);
router.post('/reports/:id/delete-user', deleteReportedUser);

export default router;
