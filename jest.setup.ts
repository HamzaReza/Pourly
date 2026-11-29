import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock';

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage);

// Safe-area insets are zero in tests unless a file provides its own mock (overlays and sheets
// read them outside a provider).
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);

// The audio engine is native (JSI); tests use the library's own mock (no output, no native calls).
jest.mock('react-native-audio-api', () => jest.requireActual('react-native-audio-api/mock'));
