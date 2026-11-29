export interface User {
  id: number;
  displayId?: string;
  name: string;
  email: string;
  role: string;
  permissions?: string[];
  avatarUrl?: string;
  avatar_url?: string;
  approved?: boolean;
}

export interface AdminUser {
  id: number;
  displayId?: string;
  name: string;
  email: string;
  role: string;
  approved: boolean;
  permissions?: string[];
  actions?: never;
}
