export type Role = 'admin' | 'member';

export interface UserDto {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  hasAvatar: boolean;
}
