import React, { useEffect, useRef, useState } from 'react';
import { Linking, Platform, StyleSheet, Switch, Text, View } from 'react-native';
import { useTheme, useThemeStyles } from '../contexts/ThemeContext';
import { voiceEntryNative } from '../services/voiceEntryNative';
import { fontFamily, fontFamilyBold } from '../theme';
import InlineNotice from './InlineNotice';
import PrimaryButton from './PrimaryButton';
import SelectionField from './SelectionField';

const steps = [
  'No app Atalhos, abra Automação, toque em + e procure Transação ou Carteira.',
  'Marque apenas o cartão da Carteira que corresponde ao destino acima. Escolha Executar Imediatamente.',
  'Crie uma automação em branco, busque ViKash e selecione Registrar compra do Apple Pay. Em Destino no ViKash, escolha o destino ativo.',
  'Em Valor e Estabelecimento, selecione os dados da Entrada do Atalho. Em Moeda, use o código da entrada quando disponível. Digite BRL apenas para compras em reais.',
  'Se a entrada oferecer a data ou o ID da transação, vincule esses campos também.',
  'Toque em Concluído. Depois de pagar, confira a compra no extrato ou na fatura do ViKash.',
];

export default function ApplePaySettings({ session }) {
  if (Platform.OS !== 'ios' || parseInt(Platform.Version, 10) < 18 || !session?.user?.uuid) return null;
  const native = voiceEntryNative();
  if (!native?.configureApplePay) return null;
  return <Enrollment key={session.user.uuid} native={native} session={session} />;
}

function Enrollment({ native, session }) {
  const { loadApplePaySettings, enableApplePay, disableApplePay } = require('../services/applePay');
  const { colors } = useTheme();
  const styles = useThemeStyles(createStyles);
  const [destination, setDestination] = useState('');
  const [options, setOptions] = useState([]);
  const [enabled, setEnabled] = useState(false);
  const [serverEnabled, setServerEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [notificationsAllowed, setNotificationsAllowed] = useState(false);
  const [notificationMessage, setNotificationMessage] = useState('');
  const submitting = useRef(false);
  const { accessToken, user: { uuid: profileId } } = session;

  useEffect(() => {
    if (saving) return;
    const controller = new AbortController();
    setLoading(true);
    loadApplePaySettings(native, profileId, accessToken, controller.signal)
      .then(settings => {
        if (controller.signal.aborted) return;
        setDestination(previous => settings.destination || previous);
        setOptions(settings.options);
        setEnabled(settings.enabled);
        setServerEnabled(settings.serverEnabled);
        if (settings.catalogError) setError('Não foi possível carregar todos os destinos.');
      })
      .catch(failure => {
        if (!controller.signal.aborted) setError(failure.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [accessToken, attempt, loadApplePaySettings, native, profileId, saving]);

  const selected = options.find(option => option.value === destination);

  useEffect(() => {
    if (!enabled || !native.hasApplePayReviewNotifications) return;
    let active = true;
    native.hasApplePayReviewNotifications().then(allowed => {
      if (active) setNotificationsAllowed(allowed);
    }).catch(() => {});
    return () => { active = false; };
  }, [enabled, native]);

  async function allowNotifications() {
    setNotificationMessage('');
    try {
      const allowed = await native.requestApplePayReviewNotifications();
      setNotificationsAllowed(allowed);
      if (!allowed) setNotificationMessage('Permita as notificações do ViKash nos Ajustes do iPhone para receber avisos.');
    } catch {
      setNotificationMessage('Não foi possível solicitar permissão para os avisos.');
    }
  }

  async function toggle(next) {
    if (submitting.current || (next && !selected)) return;
    submitting.current = true;
    setSaving(true);
    setError('');
    try {
      if (next) await enableApplePay(native, profileId, accessToken, selected);
      else await disableApplePay(native, profileId, accessToken);
      setEnabled(next);
      setServerEnabled(next);
    } catch (failure) {
      setError(failure.message || 'Não foi possível atualizar o registro do Apple Pay.');
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.heading}>Apple Pay</Text>
      <View style={styles.group}>
        <View style={styles.row}>
          <View style={styles.copy}>
            <Text style={styles.label}>Registro automático</Text>
            <Text style={styles.caption}>Registra compras em reais. O Gemini recebe valor, estabelecimento, moeda e data para classificar a despesa.</Text>
          </View>
          <Switch
            accessibilityLabel="Registro automático do Apple Pay"
            value={serverEnabled}
            disabled={loading || saving || (!serverEnabled && !selected)}
            onValueChange={toggle}
            trackColor={{ false: colors.toggleTrackOff, true: colors.toggleTrackOn }}
            thumbColor={colors.toggleThumb}
            ios_backgroundColor={colors.toggleTrackOff}
          />
        </View>
        <SelectionField
          label="Conta ou cartão de destino"
          placeholder={loading ? 'Carregando destinos…' : 'Escolha no ViKash'}
          options={options}
          value={destination}
          onChange={setDestination}
          disabled={loading || saving || serverEnabled}
        />
        <InlineNotice message={error} error />
        {!!error && <PrimaryButton title="Atualizar configuração" outlined onPress={() => {
          setError('');
          setAttempt(value => value + 1);
        }} />}
        {serverEnabled && !enabled && !!selected && (
          <PrimaryButton title="Vincular a este iPhone" outlined disabled={loading || saving} onPress={() => toggle(true)} />
        )}
        {enabled && (
          <View style={styles.copy}>
            {!!native.requestApplePayReviewNotifications && !notificationsAllowed && (
              <PrimaryButton title="Ativar avisos de revisão" outlined onPress={allowNotifications} />
            )}
            <Text style={styles.caption}>Compras com categoria incerta ficam disponíveis para revisão no extrato.</Text>
            <InlineNotice message={notificationMessage} />
            <Text accessibilityRole="header" style={styles.label}>Configure no app Atalhos</Text>
            {steps.map((step, index) => <Text key={step} style={styles.caption}>{index + 1}. {step}</Text>)}
            <PrimaryButton title="Abrir Atalhos" outlined onPress={() => {
              Linking.openURL('shortcuts://').catch(() => setError('Abra o app Atalhos pelo iPhone.'));
            }} />
          </View>
        )}
      </View>
    </View>
  );
}

const createStyles = colors => StyleSheet.create({
  section: { marginTop: 30 },
  heading: { fontFamily: fontFamilyBold, fontSize: 21, lineHeight: 28, color: colors.text, marginBottom: 12 },
  group: { backgroundColor: colors.surface, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, padding: 18, gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  copy: { flex: 1, gap: 8 },
  label: { fontFamily, fontSize: 16, lineHeight: 23, color: colors.text },
  caption: { fontFamily, fontSize: 13, lineHeight: 20, color: colors.secondary },
});
