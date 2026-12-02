import { Injectable, signal } from '@angular/core';

const IP_GEOLOCATION_URL =
  'https://ipwho.is/?fields=success,message,city,region,country,latitude,longitude';

export interface IpLocation {
  city: string;
  region: string;
  country: string;
  latitude: number;
  longitude: number;
}

interface IpGeolocationResponse {
  success: boolean;
  message?: string;
  city?: string | null;
  region?: string | null;
  country?: string | null;
  latitude?: number;
  longitude?: number;
}

@Injectable({ providedIn: 'root' })
export class IpGeolocationService {
  readonly location = signal<IpLocation | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  private request: Promise<void> | null = null;

  load(): Promise<void> {
    if (this.location()) return Promise.resolve();
    if (this.request) return this.request;

    this.error.set('');
    this.loading.set(true);
    this.request = this.detectLocation().finally(() => this.loading.set(false));
    return this.request;
  }

  retry(): Promise<void> {
    if (this.loading()) return this.load();
    this.request = null;
    return this.load();
  }

  private async detectLocation(): Promise<void> {
    try {
      const response = await fetch(IP_GEOLOCATION_URL);
      if (!response.ok) throw new Error(`El servicio respondió con el estado ${response.status}.`);
      const result = (await response.json()) as IpGeolocationResponse;
      if (
        !result.success ||
        typeof result.latitude !== 'number' ||
        typeof result.longitude !== 'number' ||
        !Number.isFinite(result.latitude) ||
        !Number.isFinite(result.longitude)
      ) {
        throw new Error(result.message || 'El servicio no devolvió una ubicación válida.');
      }

      this.location.set({
        city: result.city?.trim() ?? '',
        region: result.region?.trim() ?? '',
        country: result.country?.trim() ?? '',
        latitude: result.latitude,
        longitude: result.longitude,
      });
    } catch {
      this.error.set(
        'No se pudo estimar tu ubicación por IP. Puedes seguir viendo los eventos destacados o reintentar.',
      );
    }
  }
}
