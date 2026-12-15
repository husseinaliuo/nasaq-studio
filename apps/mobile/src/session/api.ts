import { createApiClient } from '@nasaq/api';
import Constants from 'expo-constants';
import { fetch as expoFetch } from 'expo/fetch';
import { readToken } from './storage';

/** The API address for this build (staging for development and testers), from app.config.ts. */
export const API_URL =
  (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl ?? '';

/** expo/fetch reads the answer as it arrives, so the scenario shows while it is written. */
const streamFetch = ((input: string | URL | Request, init?: RequestInit) =>
  expoFetch(String(input), init as Parameters<typeof expoFetch>[1])) as unknown as typeof fetch;

export const api = createApiClient({
  baseUrl: API_URL,
  native: true,
  getToken: readToken,
  streamFetch,
});
