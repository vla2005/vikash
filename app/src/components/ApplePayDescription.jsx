import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, TextInput } from 'react-native';
import { useInputTheme, useThemeStyles } from '../contexts/ThemeContext';
import { notifyFinancialChange } from '../services/financialChanges';
import { fontFamily } from '../theme';
import { formatCurrency } from '../utils/money';
import ConfirmationDialog from './ConfirmationDialog';
import PrimaryButton from './PrimaryButton';

export default function ApplePayDescription({ uuid, amount, merchant, accessToken, reviewRequest, onSaved }) {
  const [visible, setVisible] = useState(!!reviewRequest);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const savingRef = useRef(false);
  const inputTheme = useInputTheme();
  const styles = useThemeStyles(createStyles);

  useEffect(() => {
    if (reviewRequest) setVisible(true);
  }, [reviewRequest]);

  async function save() {
    const description = text.trim();
    if (!description || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      const { describeApplePayPurchase } = require('../services/applePay');
      await describeApplePayPurchase(uuid, description, accessToken);
      setVisible(false);
      notifyFinancialChange();
      onSaved();
    } catch (failure) {
      setError(failure.message || 'Não foi possível completar a descrição.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return <>
    <PrimaryButton title="Adicionar descrição" outlined onPress={() => setVisible(true)} />
    <ConfirmationDialog
      visible={visible}
      title="O que você comprou?"
      message={`Compra de ${formatCurrency(amount)} em ${merchant}. A descrição ajuda o ViKash a classificar a despesa.`}
      cancelText="Agora não"
      confirmText="Salvar"
      confirmDisabled={!text.trim()}
      loading={saving}
      error={error}
      onCancel={() => setVisible(false)}
      onConfirm={save}
    >
      <TextInput
        {...inputTheme}
        accessibilityLabel="Descrição da compra"
        value={text}
        onChangeText={setText}
        maxLength={255}
        editable={!saving}
        placeholder="Ex.: livro de Java"
        style={styles.input}
      />
    </ConfirmationDialog>
  </>;
}

const createStyles = colors => StyleSheet.create({
  input: {
    marginTop: 12,
    minHeight: 48,
    paddingHorizontal: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: 12,
    color: colors.text,
    fontFamily,
    fontSize: 16,
  },
});
