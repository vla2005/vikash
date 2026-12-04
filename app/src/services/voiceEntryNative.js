import { Platform } from 'react-native';
export function voiceEntryNative() {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return null;
  return require('expo').requireOptionalNativeModule('VikashVoiceEntry');
}
