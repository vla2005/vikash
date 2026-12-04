import React, { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';
import { OnboardingProvider } from '../contexts/OnboardingContext';
import { voiceEntryNative } from '../services/voiceEntryNative';

export default function VoiceEntryModal({ standalone = false }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const native = voiceEntryNative();
    if (!native) return;

    let mounted = true;
    async function openPendingEntry() {
      if (AppState.currentState !== 'active') return;
      const requested = await native.takePendingLaunch();
      if (requested && mounted && AppState.currentState !== 'background') setVisible(true);
    }
    const check = () => { openPendingEntry().catch(() => {}); };
    const launch = native.addListener('onOpenVoiceEntry', check);
    const foreground = AppState.addEventListener('change', state => {
      if (state === 'background') setVisible(false);
      else if (state === 'active') check();
    });
    check();

    return () => {
      mounted = false;
      launch.remove();
      foreground.remove();
    };
  }, []);

  if (!visible) return null;
  const { VoiceEntry } = require('../screens/VoiceEntryRoot');
  const entry = <VoiceEntry onDismiss={() => setVisible(false)} />;
  return (
    <FullWindowOverlay unstable_accessibilityContainerViewIsModal>
      <SafeAreaProvider>
        {standalone ? <OnboardingProvider>{entry}</OnboardingProvider> : entry}
      </SafeAreaProvider>
    </FullWindowOverlay>
  );
}
