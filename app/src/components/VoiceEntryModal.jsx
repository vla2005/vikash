import React, { useEffect, useState } from 'react';
import { AppState, Modal } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { voiceEntryNative } from '../services/voiceEntryNative';

export default function VoiceEntryModal() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const native = voiceEntryNative();
    if (!native) return;

    let mounted = true;
    async function openPendingEntry() {
      if (AppState.currentState !== 'active') return;
      if ((await native.takePendingLaunch()) && mounted) setVisible(true);
    }
    const check = () => { openPendingEntry().catch(() => {}); };
    const launch = native.addListener('onOpenVoiceEntry', check);
    const foreground = AppState.addEventListener('change', check);
    check();

    return () => {
      mounted = false;
      launch.remove();
      foreground.remove();
    };
  }, []);

  if (!visible) return null;
  const { VoiceEntry } = require('../screens/VoiceEntryRoot');
  const dismiss = () => setVisible(false);
  return (
    <Modal presentationStyle="fullScreen" onRequestClose={dismiss}>
      <SafeAreaProvider>
        <VoiceEntry onDismiss={dismiss} />
      </SafeAreaProvider>
    </Modal>
  );
}
