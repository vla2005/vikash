import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { TextInput } from 'react-native';
import ApplePayDescription from '../src/components/ApplePayDescription';
import ConfirmationDialog from '../src/components/ConfirmationDialog';
import PrimaryButton from '../src/components/PrimaryButton';
import { describeApplePayPurchase } from '../src/services/applePay';

jest.mock('../src/components/ConfirmationDialog', () => 'ConfirmationDialog');
jest.mock('../src/components/PrimaryButton', () => 'PrimaryButton');
jest.mock('../src/services/applePay', () => ({
  describeApplePayPurchase: jest.fn(async () => {}),
}));

test('ignoring the prompt keeps the purchase and lets the user describe it later', async () => {
  const reload = jest.fn();
  let tree;
  await act(async () => {
    tree = renderer.create(<ApplePayDescription uuid="purchase" amount={50} merchant="Amazon" accessToken="token"
      reviewRequest={1} onSaved={reload} />);
  });
  try {
    const dialog = () => tree.root.findByType(ConfirmationDialog).props;
    expect(dialog().visible).toBe(true);
    expect(dialog().message).toContain('Amazon');
    expect(dialog().confirmDisabled).toBe(true);
    await act(async () => dialog().onCancel());
    expect(dialog().visible).toBe(false);
    expect(describeApplePayPurchase).not.toHaveBeenCalled();
    await act(async () => tree.root.findByType(PrimaryButton).props.onPress());
    await act(async () => tree.root.findByType(TextInput).props.onChangeText('  Livro de Java  '));
    await act(async () => dialog().onConfirm());
    expect(describeApplePayPurchase).toHaveBeenCalledWith('purchase', 'Livro de Java', 'token');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(dialog().visible).toBe(false);
  } finally {
    await act(async () => tree?.unmount());
  }
});
