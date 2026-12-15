// The device's secure store, kept in memory for the tests.
jest.mock('expo-secure-store', () => {
  const store = new Map();
  return {
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
    getItemAsync: jest.fn(async (key) => store.get(key) ?? null),
    setItemAsync: jest.fn(async (key, value) => void store.set(key, value)),
    deleteItemAsync: jest.fn(async (key) => void store.delete(key)),
    __store: store,
  };
});

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: { apiUrl: 'https://api.test', variant: 'development' } } },
}));

jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(async () => undefined),
  NotificationFeedbackType: { Success: 'success', Error: 'error', Warning: 'warning' },
}));

jest.mock('expo-font', () => ({
  ...jest.requireActual('expo-font'),
  useFonts: () => [true, null],
}));

// The streaming fetch goes through the same fake server as every other call.
jest.mock('expo/fetch', () => ({ fetch: (...args) => global.fetch(...args) }));

// The phone's video player: a plain view that says what it plays.
jest.mock('expo-video', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    useVideoPlayer: jest.fn((source) => {
      const listeners = {};
      const player = {
        source,
        play: jest.fn(),
        pause: jest.fn(),
        replace: jest.fn((next) => {
          player.source = next;
        }),
        addListener: jest.fn((name, listener) => {
          listeners[name] = listener;
          return { remove: jest.fn() };
        }),
        // Tests call this to act as the player reaching the end.
        emit: (name) => listeners[name]?.(),
      };
      return player;
    }),
    VideoView: ({ player, ...rest }) =>
      React.createElement(View, { testID: 'video', accessibilityHint: player.source, ...rest }),
  };
});

jest.mock('expo-file-system', () => {
  class File {
    constructor(...parts) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
    }
  }
  File.downloadFileAsync = jest.fn(async (_url, destination) => destination);
  return { File, Paths: { cache: { uri: 'file:///cache' } } };
});

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => undefined),
}));

// The phone's notifications: off unless a test turns them on.
jest.mock('@/push/device', () => ({
  VIDEO_CHANNEL: 'videos',
  phonePush: jest.fn(async () => null),
  showWhileOpen: jest.fn(),
  onTap: jest.fn(() => () => undefined),
}));
