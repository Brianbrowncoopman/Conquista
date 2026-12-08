import type { ProgressState } from '../game/progress/levelProgress';

export type SessionMode = 'GUEST' | 'USER';

export interface PlayerSession {
  mode: SessionMode;
  uid?: string;
  username: string;
  email?: string;
  isAdFree: boolean;
}

export interface CloudPlayerData extends ProgressState {
  username: string;
  isAdFree: boolean;
  updatedAt: number;
}