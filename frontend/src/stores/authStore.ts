import { create } from 'zustand';
import type { AuthUser, UserProfile } from '@/types/protocol';
import {
  fetchMe,
  fetchProfile,
  getAuthToken,
  logout as clearToken,
  saveProfile,
} from '@/services/auth';

interface AuthStoreState {
  user: AuthUser | null;
  profile: UserProfile | null;
  authModalOpen: boolean;
  initializing: boolean;
  setAuthModalOpen: (open: boolean) => void;
  initAuth: () => Promise<void>;
  onAuthSuccess: () => Promise<void>;
  logout: () => void;
  updateProfile: (patch: Partial<Omit<UserProfile, 'updated_at'>>) => Promise<void>;
}

export const useAuthStore = create<AuthStoreState>((set) => ({
  user: null,
  profile: null,
  authModalOpen: false,
  initializing: true,

  setAuthModalOpen: (open) => set({ authModalOpen: open }),

  initAuth: async () => {
    if (!getAuthToken()) {
      set({ initializing: false, user: null, profile: null });
      return;
    }
    try {
      const user = await fetchMe();
      const profile = await fetchProfile();
      set({ user, profile, initializing: false });
    } catch {
      clearToken();
      set({ initializing: false, user: null, profile: null });
    }
  },

  onAuthSuccess: async () => {
    try {
      const user = await fetchMe();
      const profile = await fetchProfile();
      set({ user, profile, authModalOpen: false });
    } catch {
      set({ authModalOpen: false });
    }
  },

  logout: () => {
    clearToken();
    set({ user: null, profile: null });
  },

  updateProfile: async (patch) => {
    const saved = await saveProfile(patch);
    set({ profile: saved });
  },
}));
