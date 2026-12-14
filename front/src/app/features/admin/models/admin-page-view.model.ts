export type AdminPageView =
  | 'home'
  | 'notifications'
  | 'events-home'
  | 'trips-home'
  | 'event-list'
  | 'interests'
  | 'plans'
  | 'groups'
  | 'reports'
  | 'avatars'
  | 'users'
  | 'trip-manage'
  | 'trip-create'
  | 'trip-edit'
  | 'trip-list'
  | 'trip-categories'
  | 'trip-category-list'
  | 'trip-category-create'
  | 'trip-insurances'
  | 'trip-insurance-list'
  | 'trip-insurance-create';

export type AdminEventTab = 'upcoming' | 'past' | 'archived' | 'published' | 'pending' | 'rejected';
