import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { AppState } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import VoiceEntryModal from '../src/components/VoiceEntryModal';

jest.mock('../src/screens/VoiceEntryRoot', () => ({ VoiceEntry: 'VoiceEntry' }));
jest.mock('../src/contexts/OnboardingContext', () => ({
  OnboardingProvider: ({ children }) => children,
}));
jest.mock('react-native-screens', () => ({
  FullWindowOverlay: ({ children }) => children,
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }) => children,
}));

test('the shortcut can reopen after dismissal and closes when the app goes to the background', async () => {
  let pending = true;
  let onOpen, onStateChange, tree;
  const originalState = AppState.currentState;
  AppState.currentState = 'background';
  const appStateSubscription = jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    onStateChange = listener;
    return { remove() {} };
  });
  requireOptionalNativeModule.mockReturnValueOnce({
    addListener(_, listener) {
      onOpen = listener;
      return { remove() {} };
    },
    async takePendingLaunch() {
      const requested = pending;
      pending = false;
      return requested;
    },
  });

  try {
    await act(async () => { tree = renderer.create(<VoiceEntryModal />); });
    expect(tree.root.findAllByType('VoiceEntry')).toHaveLength(0);

    AppState.currentState = 'active';
    await act(async () => onStateChange('active'));
    await act(async () => tree.root.findByType('VoiceEntry').props.onDismiss());
    expect(tree.root.findAllByType('VoiceEntry')).toHaveLength(0);

    pending = true;
    await act(async () => onOpen());
    expect(tree.root.findAllByType('VoiceEntry')).toHaveLength(1);

    AppState.currentState = 'background';
    await act(async () => onStateChange('background'));
    expect(tree.root.findAllByType('VoiceEntry')).toHaveLength(0);
  } finally {
    await act(async () => tree?.unmount());
    AppState.currentState = originalState;
    appStateSubscription.mockRestore();
    jest.restoreAllMocks();
  }
});
