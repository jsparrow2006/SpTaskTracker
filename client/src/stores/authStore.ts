import { create } from 'zustand';
import type { AuthUser } from '@sptt/shared';
import { api, ApiError } from '../lib/api';

export type AuthStatus = 'loading' | 'guest' | 'authed';

interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
  /** Нужна ли форма создания первого пользователя. */
  setupRequired: boolean | null;
  /** Проверить сессию при загрузке приложения. */
  checkSession: () => Promise<void>;
  /** Проверить, создан ли первый пользователь. */
  checkSetup: () => Promise<void>;
  /** Создать первого пользователя (только пока аккаунтов нет). */
  setup: (email: string, username: string, password: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  status: 'loading',
  user: null,
  setupRequired: null,

  checkSession: async () => {
    try {
      const { user } = await api.get<{ user: AuthUser }>('/api/auth/me');
      set({ status: 'authed', user });
    } catch {
      set({ status: 'guest', user: null });
    }
  },

  checkSetup: async () => {
    try {
      const { setupRequired } = await api.get<{ setupRequired: boolean }>('/api/auth/setup');
      set({ setupRequired });
    } catch {
      set({ setupRequired: false });
    }
  },

  setup: async (email, username, password) => {
    try {
      const { user } = await api.post<{ user: AuthUser }>('/api/auth/setup', { email, username, password });
      set({ status: 'authed', user, setupRequired: false });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(0, 'Не удалось создать пользователя. Проверьте соединение.');
    }
  },

  login: async (email, password) => {
    try {
      const { user } = await api.post<{ user: AuthUser }>('/api/auth/login', { email, password });
      set({ status: 'authed', user });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(0, 'Не удалось войти. Проверьте соединение.');
    }
  },

  logout: async () => {
    try {
      await api.post('/api/auth/logout');
    } finally {
      set({ status: 'guest', user: null });
    }
  },
}));
