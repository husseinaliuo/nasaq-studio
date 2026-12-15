import { createApiClient } from '@nasaq/api';
import Constants from 'expo-constants';
import { readToken } from './storage';

/** The API address for this build (staging for development and testers), from app.config.ts. */
export const API_URL =
  (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl ?? '';

export const api = createApiClient({ baseUrl: API_URL, native: true, getToken: readToken });
