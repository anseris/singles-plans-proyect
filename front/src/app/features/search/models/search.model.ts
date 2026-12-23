import type { EventItem } from '../../events/models/event.model';
import type { GroupItem } from '../../groups/models/group.model';
import type { TripItem } from '../../trips/models/trip.model';

export type SearchKind = 'all' | 'events' | 'groups' | 'trips';

export type SearchResultItem =
  | (EventItem & { kind: 'event' })
  | (GroupItem & { kind: 'group' })
  | (TripItem & { kind: 'trip' });

export interface SearchResponse {
  items: SearchResultItem[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

export interface SearchFilters {
  q: string;
  type: SearchKind;
  city: string;
  dateFrom: string;
  dateTo: string;
  page: number;
}
