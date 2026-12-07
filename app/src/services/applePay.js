import { API_BASE_URL } from '../config/api';
import { fetchAccounts } from './accounts';
import { ApiError, authenticatedFetch, deleteJson, putJson } from './apiClient';
import { fetchCreditCards } from './creditCards';

const settingsPath = '/api/apple-pay/settings';

export async function loadApplePaySettings(native, profileId, token, signal) {
  const [local, settings, accounts, cards] = await Promise.allSettled([
    native.applePayActivationId(profileId, API_BASE_URL),
    authenticatedFetch(settingsPath, { signal }, token),
    fetchAccounts(token, signal),
    fetchCreditCards(token, signal),
  ]);
  if (settings.status === 'rejected' || !settings.value.ok) {
    throw new ApiError('Não foi possível carregar a integração com o Apple Pay.', settings.value?.status);
  }
  const server = await settings.value.json();
  const destination = server.enabled ? `${server.kind}:${server.destinationUuid}` : '';
  return {
    destination,
    enabled: !!server.activationId && server.activationId === local.value,
    serverEnabled: server.enabled,
    catalogError: accounts.status === 'rejected' || cards.status === 'rejected',
    options: [
      ...(cards.value || []).map(card => ({
        label: `Crédito · ${card.financialInstitution?.name || 'Cartão'} final ${card.lastFourDigits}`,
        value: `CREDIT_CARD:${card.uuid}`,
      })),
      ...(accounts.value || []).map(account => ({
        label: `Débito · ${account.description}`,
        value: `DEBIT_CARD:${account.uuid}`,
      })),
    ],
  };
}

export async function enableApplePay(native, profileId, token, destination) {
  const [kind, destinationUuid] = destination.value.split(':');
  const { activationId, credential } = await putJson(settingsPath, { kind, destinationUuid }, token);
  try {
    await native.configureApplePay(profileId, API_BASE_URL, activationId, destination.label, credential);
  } catch (failure) {
    await deleteJson(settingsPath, token).catch(() => {});
    throw failure;
  }
}

export async function disableApplePay(native, profileId, token) {
  await deleteJson(settingsPath, token);
  // The revoked credential is already unusable if iOS cannot remove its local copy.
  await native.disableApplePay(profileId, API_BASE_URL).catch(() => {});
}
