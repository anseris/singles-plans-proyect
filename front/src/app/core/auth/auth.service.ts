import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export type ContactPermission = 'organizadores' | 'miembros-grupos' | 'cualquiera' | 'nadie';

export interface AppUser {
  id: string;
  name: string;
  email: string;
  role: 'user' | 'admin';
  superusuario?: boolean;
  location?: string;
  avatarUrl?: string;
  createdAt?: string;
  aboutMe?: string;
  showGroups?: boolean;
  showMaritalStatus?: boolean;
  showSocialLinks?: boolean;
  showOccupation?: boolean;
  showInterests?: boolean;
  birthDate?: string;
  gender?: string;
  interests?: string[];
  radiusKm?: number | null;
  availability?: string[];
  welcomePending?: boolean;
  maritalStatus?: string;
  phone?: string;
  showPhone?: boolean;
  occupation?: string;
  contactPermission?: ContactPermission;
  language?: string;
  timezone?: string;
  facebookUrl?: string;
  instagramUrl?: string;
  twitterUrl?: string;
  linkedinUrl?: string;
  deactivatedAt?: string | null;
}

export type Preferences = Pick<AppUser, 'location' | 'radiusKm' | 'interests' | 'availability'>;

export interface ProfileInput {
  language: string;
  timezone: string;
  name: string;
  location: string;
  radiusKm: number | null;
  aboutMe: string;
  showGroups: boolean;
  showMaritalStatus: boolean;
  showSocialLinks: boolean;
  showOccupation: boolean;
  showInterests: boolean;
  birthDate: string;
  gender: string;
  interests: string[];
  availability: string[];
  maritalStatus: string;
  phone?: string;
  showPhone?: boolean;
  occupation: string;
  contactPermission: ContactPermission;
  facebookUrl: string;
  instagramUrl: string;
  twitterUrl: string;
  linkedinUrl: string;
  avatar?: File | null;
  avatarOptionId?: string;
  removeAvatar?: boolean;
}

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  location: string;
  adultConfirmed: boolean;
  captchaToken: string;
}

interface AuthResponse {
  token: string;
  user: AppUser;
  rememberMe?: boolean;
}

interface ResetPasswordResponse extends AuthResponse {
  message: string;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  readonly user = signal<AppUser | null>(null);

  async login(email: string, password: string, rememberMe = false): Promise<void> {
    this.setSession(
      await firstValueFrom(
        this.http.post<AuthResponse>('/api/auth/login', {
          email,
          password,
          rememberMe,
        }),
      ),
    );
  }

  async register(input: RegisterInput): Promise<void> {
    this.setSession(await firstValueFrom(this.http.post<AuthResponse>('/api/auth/register', input)));
  }

  oauthUrl(provider: 'google' | 'apple' | 'facebook'): string {
    const configuredOrigin =
      typeof window === 'undefined'
        ? ''
        : (window.SINGLESPLANS_CONFIG?.apiOrigin?.trim() ?? '').replace(/\/+$/, '');
    const origin = configuredOrigin || '';
    return `${origin}/api/auth/oauth/${provider}`;
  }

  async savePreferences(input: Preferences): Promise<void> {
    const account = this.user()?.id;
    if (!account) throw new Error('Inicia sesión para guardar tus preferencias.');
    const updated = await firstValueFrom(
      this.http.patch<AppUser>('/api/auth/me/preferences', input),
    );
    if (this.user()?.id === account && updated.id === account) this.user.set(updated);
  }

  async updateProfile(input: ProfileInput): Promise<void> {
    const body = new FormData();
    body.append('language', input.language);
    body.append('timezone', input.timezone);
    body.append('name', input.name);
    body.append('location', input.location);
    body.append('radiusKm', input.radiusKm === null ? '' : String(input.radiusKm));
    body.append('aboutMe', input.aboutMe);
    body.append('showGroups', String(input.showGroups));
    body.append('showMaritalStatus', String(input.showMaritalStatus));
    body.append('showSocialLinks', String(input.showSocialLinks));
    body.append('showOccupation', String(input.showOccupation));
    body.append('showInterests', String(input.showInterests));
    body.append('birthDate', input.birthDate);
    body.append('gender', input.gender);
    body.append('interests', JSON.stringify(input.interests));
    body.append('availability', JSON.stringify(input.availability));
    body.append('maritalStatus', input.maritalStatus);
    if (input.phone !== undefined) body.append('phone', input.phone);
    if (input.showPhone !== undefined) body.append('showPhone', String(input.showPhone));
    body.append('occupation', input.occupation);
    body.append('contactPermission', input.contactPermission);
    body.append('facebookUrl', input.facebookUrl);
    body.append('instagramUrl', input.instagramUrl);
    body.append('twitterUrl', input.twitterUrl);
    body.append('linkedinUrl', input.linkedinUrl);
    if (input.avatar) body.append('avatar', input.avatar, input.avatar.name);
    if (input.avatarOptionId) body.append('avatarOptionId', input.avatarOptionId);
    if (input.removeAvatar) body.append('removeAvatar', 'true');
    this.user.set(await firstValueFrom(this.http.patch<AppUser>('/api/auth/me', body)));
  }

  changePassword(currentPassword: string, newPassword: string): Promise<{ message: string }> {
    return firstValueFrom(
      this.http.post<{ message: string }>('/api/auth/password/change', {
        currentPassword,
        newPassword,
      }),
    );
  }

  async deactivateAccount(): Promise<{ message: string }> {
    const response = await firstValueFrom(
      this.http.post<{ message: string }>('/api/auth/me/deactivate', {}),
    );
    this.logout();
    return response;
  }

  async reactivateAccount(): Promise<{ message: string }> {
    const response = await firstValueFrom(
      this.http.post<{ message: string; user: AppUser }>('/api/auth/me/reactivate', {}),
    );
    this.user.set(response.user);
    return { message: response.message };
  }

  async deleteAccount(): Promise<void> {
    await firstValueFrom(this.http.delete<void>('/api/auth/me'));
    this.logout();
  }

  async completeOAuth(token: string): Promise<void> {
    sessionStorage.setItem('singles-plans-token', token);
    localStorage.removeItem('singles-plans-token');
    try {
      this.user.set(await firstValueFrom(this.http.get<AppUser>('/api/auth/me')));
    } catch (error) {
      this.logout();
      throw error;
    }
  }

  requestPasswordReset(email: string, captchaToken: string): Promise<{ message: string }> {
    return firstValueFrom(
      this.http.post<{ message: string }>('/api/auth/password/forgot', {
        email,
        captchaToken,
      }),
    );
  }

  async resetPassword(
    token: string,
    password: string,
    captchaToken: string,
  ): Promise<ResetPasswordResponse> {
    const response = await firstValueFrom(
      this.http.post<ResetPasswordResponse>('/api/auth/password/reset', {
        token,
        password,
        captchaToken,
      }),
    );
    this.setSession(response);
    return response;
  }

  async restoreSession(): Promise<void> {
    if (!this.token()) return;
    try {
      this.user.set(await firstValueFrom(this.http.get<AppUser>('/api/auth/me')));
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 401) {
        this.logout();
        return;
      }
      throw error;
    }
  }

  logout(): void {
    sessionStorage.removeItem('singles-plans-token');
    localStorage.removeItem('singles-plans-token');
    this.user.set(null);
  }

  setSuperusuario(value: boolean): void {
    const currentUser = this.user();
    if (currentUser) this.user.set({ ...currentUser, superusuario: value });
  }

  token(): string | null {
    return sessionStorage.getItem('singles-plans-token') ?? localStorage.getItem('singles-plans-token');
  }

  private setSession(response: AuthResponse): void {
    sessionStorage.setItem('singles-plans-token', response.token);
    if (response.rememberMe) localStorage.setItem('singles-plans-token', response.token);
    else localStorage.removeItem('singles-plans-token');
    this.user.set(response.user);
  }
}
