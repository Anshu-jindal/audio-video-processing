import { request } from './http-client';
import type {
  ActiveSession,
  AdminUser,
  AppSettings,
  AuthConfig,
  AuthPayload,
  Health,
  Job,
  Media,
  PageMeta,
  Paginated,
  Role,
  Transcript,
  User,
} from './types';

export interface ListMediaParams {
  page?: number;
  pageSize?: number;
  search?: string;
  /** `all` is honoured for administrators only. */
  scope?: 'mine' | 'all';
}

export const mediaApi = {
  async list(params: ListMediaParams = {}): Promise<Paginated<Media>> {
    const { data, meta } = await request<Media[], PageMeta>('/api/media', {
      query: { ...params },
    });

    return { items: data, meta };
  },

  async get(id: string): Promise<Media> {
    return (await request<Media>(`/api/media/${id}`)).data;
  },

  async remove(id: string): Promise<void> {
    await request<void>(`/api/media/${id}`, { method: 'DELETE' });
  },
};

export const transcriptionApi = {
  async start(mediaId: string): Promise<Job> {
    return (await request<Job>(`/api/media/${mediaId}/transcriptions`, { method: 'POST' })).data;
  },

  async cancel(jobId: string): Promise<Job> {
    return (await request<Job>(`/api/jobs/${jobId}/cancel`, { method: 'POST' })).data;
  },

  async getTranscript(mediaId: string): Promise<Transcript> {
    return (await request<Transcript>(`/api/media/${mediaId}/transcript`)).data;
  },
};

export const healthApi = {
  async get(): Promise<Health> {
    return (await request<Health>('/api/health', { auth: 'attach' })).data;
  },
};

export const authApi = {
  async config(): Promise<AuthConfig> {
    return (await request<AuthConfig>('/api/auth/config', { auth: 'none' })).data;
  },

  async login(email: string, password: string): Promise<AuthPayload> {
    return (
      await request<AuthPayload>('/api/auth/login', {
        method: 'POST',
        body: { email, password },
        auth: 'none',
      })
    ).data;
  },

  async register(input: { name: string; email: string; password: string }): Promise<AuthPayload> {
    return (
      await request<AuthPayload>('/api/auth/register', {
        method: 'POST',
        body: input,
        auth: 'none',
      })
    ).data;
  },

  async logout(): Promise<void> {
    await request<void>('/api/auth/logout', { method: 'POST', auth: 'attach' });
  },

  async updateProfile(name: string): Promise<User> {
    return (await request<User>('/api/auth/me', { method: 'PATCH', body: { name } })).data;
  },

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await request<void>('/api/auth/password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    });
  },

  async sessions(): Promise<ActiveSession[]> {
    return (await request<ActiveSession[]>('/api/auth/sessions')).data;
  },

  async revokeSession(sessionId: string): Promise<void> {
    await request<void>(`/api/auth/sessions/${sessionId}`, { method: 'DELETE' });
  },

  async revokeOtherSessions(): Promise<number> {
    return (
      await request<{ revoked: number }>('/api/auth/sessions/revoke-others', { method: 'POST' })
    ).data.revoked;
  },
};

export const adminApi = {
  async users(): Promise<AdminUser[]> {
    return (await request<AdminUser[]>('/api/admin/users')).data;
  },

  async updateUser(
    userId: string,
    update: { role?: Role; status?: 'active' | 'disabled' },
  ): Promise<AdminUser> {
    return (
      await request<AdminUser>(`/api/admin/users/${userId}`, { method: 'PATCH', body: update })
    ).data;
  },

  async revokeUserSessions(userId: string): Promise<number> {
    return (
      await request<{ revoked: number }>(`/api/admin/users/${userId}/revoke-sessions`, {
        method: 'POST',
      })
    ).data.revoked;
  },

  async settings(): Promise<AppSettings> {
    return (await request<AppSettings>('/api/admin/settings')).data;
  },

  async updateSettings(settings: AppSettings): Promise<AppSettings> {
    return (await request<AppSettings>('/api/admin/settings', { method: 'PATCH', body: settings }))
      .data;
  },
};
