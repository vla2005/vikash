import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Platform, Switch } from 'react-native';
import ApplePaySettings from '../src/components/ApplePaySettings';
import SelectionField from '../src/components/SelectionField';
import { enableApplePay, disableApplePay, loadApplePaySettings } from '../src/services/applePay';

const mockNative = { configureApplePay: jest.fn() };
jest.mock('../src/services/voiceEntryNative', () => ({
  voiceEntryNative: () => mockNative,
}));
jest.mock('../src/services/applePay', () => ({
  enableApplePay: jest.fn(async () => {}),
  disableApplePay: jest.fn(async () => {}),
  loadApplePaySettings: jest.fn(),
}));
jest.mock('../src/components/SelectionField', () => 'SelectionField');

test('Apple Pay stays off until enabled, then shows the Shortcuts tutorial', async () => {
  const version = Object.getOwnPropertyDescriptor(Platform, 'Version');
  jest.replaceProperty(Platform, 'OS', 'ios');
  Object.defineProperty(Platform, 'Version', { configurable: true, value: '26.6' });
  const session = { user: { uuid: 'profile' }, accessToken: 'access-token' };
  const destination = 'DEBIT_CARD:account';
  const option = { label: 'Débito · Conta', value: destination };
  let enrolled = false;
  enableApplePay.mockImplementation(async () => { enrolled = true; });
  disableApplePay.mockImplementation(async () => { enrolled = false; });
  loadApplePaySettings.mockImplementation(async () => ({
    enabled: enrolled, serverEnabled: enrolled, destination: enrolled ? destination : '', options: [option],
  }));
  let tree;
  try {
    await act(async () => { tree = renderer.create(<ApplePaySettings session={session} />); });
    const toggle = () => tree.root.findByType(Switch).props;
    expect(toggle().value).toBe(false);
    expect(toggle().disabled).toBe(true);
    expect(tree.root.findAllByProps({ title: 'Abrir Atalhos' })).toHaveLength(0);
    expect(enableApplePay).not.toHaveBeenCalled();

    await act(async () => tree.root.findByType(SelectionField).props.onChange(destination));
    await act(async () => toggle().onValueChange(true));
    expect(enableApplePay).toHaveBeenCalledWith(mockNative, 'profile', 'access-token', option);
    expect(toggle().value).toBe(true);
    expect(tree.root.findAllByProps({ title: 'Abrir Atalhos' })).not.toHaveLength(0);

    await act(async () => toggle().onValueChange(false));
    expect(disableApplePay).toHaveBeenCalledWith(mockNative, 'profile', 'access-token');
    expect(toggle().value).toBe(false);
    expect(tree.root.findAllByProps({ title: 'Abrir Atalhos' })).toHaveLength(0);
  } finally {
    await act(async () => tree?.unmount());
    if (version) Object.defineProperty(Platform, 'Version', version);
    else delete Platform.Version;
    jest.restoreAllMocks();
  }
});
