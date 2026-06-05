// frontend/src/store/authStore.ts
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

export interface UserRole {
  id: number;
  name: string;
}

export interface User {
  id: number;
  username: string;
  email: string;
  full_name?: string;
  is_active: boolean;
  is_superuser: boolean;
  roles: UserRole[];
}

export function isTO(user: User | null): boolean {
  if (!user) return false;
  if (user.is_superuser) return true;
  return user.roles.some(r => r.name.toLowerCase() === 'to' || r.name.toLowerCase() === 'technical officer');
}

export function isInventory(user: User | null): boolean {
  if (!user) return false;
  if (isTO(user)) return true;
  return user.roles.some(r => r.name.toLowerCase() === 'inventory' || r.name.toLowerCase() === 'inventory management');
}

export function isProduction(user: User | null): boolean {
  if (!user) return false;
  if (isTO(user)) return true;
  return user.roles.some(r => r.name.toLowerCase() === 'production');
}

export function isAccountant(user: User | null): boolean {
  if (!user) return false;
  if (isTO(user)) return false;
  return user.roles.some(r => r.name.toLowerCase() === 'accountant');
}

export function getUserDept(user: User | null): string {
  if (!user) return '';
  if (user.is_superuser) return 'to';
  const names = user.roles.map(r => r.name.toLowerCase());
  if (names.some(n => n === 'to' || n === 'technical officer')) return 'to';
  if (names.some(n => n === 'accountant')) return 'accountant';
  if (names.some(n => n === 'inventory' || n === 'inventory management')) return 'inventory';
  if (names.some(n => n === 'production')) return 'production';
  return 'general';
}

export function isPriceRestricted(user: User | null): boolean {
  if (!user) return false;
  if (isTO(user) || isAccountant(user)) return false;
  const names = user.roles.map(r => r.name.toLowerCase());
  return names.some(n => n === 'inventory' || n === 'inventory management' || n === 'production');
}

interface AuthState {
  token: string | null;
  refreshToken: string | null;
  user: User | null;
  setAuth: (token: string, user: User, refreshToken?: string) => void;
  setToken: (token: string, refreshToken?: string) => void;
  logout: () => void;
  _hasHydrated: boolean;
  setHasHydrated: (state: boolean) => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      refreshToken: null,
      user: null,
      _hasHydrated: false,
      setAuth: (token, user, refreshToken) => set({ token, user, refreshToken: refreshToken ?? null }),
      setToken: (token, refreshToken) =>
        set((state) => ({ token, refreshToken: refreshToken !== undefined ? refreshToken : state.refreshToken })),
      logout: () => set({ token: null, refreshToken: null, user: null }),
      setHasHydrated: (state) => set({ _hasHydrated: state }),
    }),
    {
      name: 'auth-storage',
      storage: createJSONStorage(() => sessionStorage),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    }
  )
);
