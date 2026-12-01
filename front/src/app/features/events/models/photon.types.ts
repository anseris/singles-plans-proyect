export interface PhotonFeatureProperties {
  name?: string;
  street?: string;
  housenumber?: string;
  postcode?: string;
  city?: string;
  district?: string;
  state?: string;
  country?: string;
  osm_id?: number | string;
  osm_type?: string;
}

export interface PhotonFeature {
  properties?: PhotonFeatureProperties;
  geometry?: { coordinates?: number[] };
}

export interface PhotonSearchResponse {
  features?: PhotonFeature[];
}

export interface PhotonPlaceSuggestion {
  name: string;
  address: string;
  placeId: string;
  latitude: number | null;
  longitude: number | null;
}
