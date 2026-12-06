import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { Platform, RefreshControl, Text, TextInput } from 'react-native';
import DockBackdrop from '../src/components/silver/DockBackdrop';
import AssistantExperience from '../src/components/assistant/AssistantExperience';
import MainTabs from '../src/navigation/MainTabs';
jest.mock('../src/hooks/useCreditDashboard', () => () => ({ data: null, loading: false, error: '', retry: jest.fn() }));
jest.mock('../src/components/DashboardInsights', () => 'DashboardInsights');
import AppHeader from '../src/components/AppHeader';
import BrandLogo from '../src/components/BrandLogo';
import { fetchDashboard } from '../src/services/dashboard';
jest.mock('../src/services/dashboard', () => ({ fetchDashboard: jest.fn(async () => ({ totalBalance: 2000, incomes: 4200, expenses: 2200 })) }));
jest.mock('../src/config/api', () => ({ API_BASE_URL: 'http://api.test' }));
import BottomNavigator from '../src/components/BottomNavigator';
import VoiceDrawer from '../src/components/VoiceDrawer';
import SwipeableRow from '../src/components/SwipeableRow';
import ConfirmationDialog from '../src/components/ConfirmationDialog';
import TransactionDetailsScreen from '../src/screens/TransactionDetailsScreen';
import CreditCardPurchaseDetailsScreen from '../src/screens/CreditCardPurchaseDetailsScreen';
import EditProfileScreen from '../src/screens/EditProfileScreen';
import ChangePasswordScreen from '../src/screens/ChangePasswordScreen';
import { createCreditCard, updateCreditCard, fetchCreditCards, fetchCreditCardDetails, distributeCreditCardInitialInvoices } from '../src/services/creditCards';
import { fetchFinancialInstitutions } from '../src/services/financialInstitutions';
jest.mock('../src/services/creditCards', () => ({ createCreditCard: jest.fn(), updateCreditCard: jest.fn(), fetchCreditCards: jest.fn(), fetchCreditCardDetails: jest.fn(), distributeCreditCardInitialInvoices: jest.fn() }));
jest.mock('../src/services/financialInstitutions', () => ({ fetchFinancialInstitutions: jest.fn() }));
import { createTransaction, fetchTransactions, fetchTransactionDetails, fetchCreditCardPurchaseDetails, deleteTransaction, updateTransaction } from '../src/services/transactions';
jest.mock('../src/services/transactions', () => ({ createTransaction: jest.fn(), updateTransaction: jest.fn(), fetchTransactions: jest.fn(async () => ({ rows: [], page: 0, hasNext: false })), fetchTransactionDetails: jest.fn(), fetchCreditCardPurchaseDetails: jest.fn(), deleteTransaction: jest.fn(), deleteCreditCardPurchase: jest.fn() }));
import { fetchAccounts, fetchAccountDetails } from '../src/services/accounts';
jest.mock('../src/services/accounts', () => ({ fetchAccounts: jest.fn(), fetchAccountDetails: jest.fn(), createAccount: jest.fn() }));
import { createDebt, fetchDebts, payDebtInstallment, updateDebt } from '../src/services/debts';
jest.mock('../src/services/debts', () => ({ createDebt: jest.fn(), fetchDebts: jest.fn(), payDebtInstallment: jest.fn(), updateDebt: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'debt-id' }));
import useToast from '../src/hooks/useToast';
jest.mock('../src/hooks/useToast', () => { const showToast = jest.fn(); return { __esModule: true, default: () => ({ showToast }) }; });
import { createCategory, deleteCategory, fetchCategories, updateCategory } from '../src/services/categories';
import { loadApplePayReview } from '../src/services/applePay';

jest.mock('../src/services/applePay', () => ({ loadApplePayReview: jest.fn() }));
jest.mock('../src/services/categories', () => ({ createCategory: jest.fn(async values => ({ ...values })), deleteCategory: jest.fn(async () => null), fetchCategories: jest.fn(), updateCategory: jest.fn(async () => null) }));
jest.mock('../src/contexts/OnboardingContext', () => {
  const value = { session: { accessToken: 'test-access', user: { uuid: 'profile' } }, profile: { name: 'Viktor Lucena' }, accounts: [], updateProfile: jest.fn(), changePassword: jest.fn() };
  return { useOnboarding: () => value };
});

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 20, left: 0, right: 0 }) }));
jest.mock('react-native-svg', () => {
  const ReactModule = require('react'); const { View } = require('react-native');
  const Shape = props => ReactModule.createElement(View, props);
  return { __esModule: true, default: Shape, Svg: Shape, G: Shape, Path: Shape, Rect: Shape, Circle: Shape, Ellipse: Shape, Line: Shape, Polyline: Shape, Defs: Shape, Stop: Shape, LinearGradient: Shape, RadialGradient: Shape };
});
jest.mock('../src/hooks/useReducedMotion', () => () => true);
jest.mock('../src/services/speechRecognition', () => ({ createSpeechRecognition: () => { throw Object.assign(new Error('Transcrição indisponível neste dispositivo.'), { code: 'recognition-unavailable' }); } }));

let renderer;

test('um aviso do Apple Pay aguarda fechar o assistente e abre o tipo atual da compra', async () => {
  const navigation = { setParams: jest.fn() };
  loadApplePayReview.mockReset().mockResolvedValue({ uuid: 'apple-pay', credit: true });
  fetchCreditCardPurchaseDetails.mockResolvedValue({
    uuid: 'apple-pay', description: 'Amazon', amount: 50, occurredAt: '2026-12-06T17:00:00',
    creditCard: { uuid: 'card', lastFourDigits: 32 }, installments: [], installmentCount: 1,
    applePayNeedsDescription: true,
  });
  await act(async () => { renderer = TestRenderer.create(<MainTabs navigation={navigation} />); });
  await act(async () => button('Pergunte ao ViKash').props.onPress());
  await act(async () => renderer.root.findByProps({ testID: 'assistant-presentation' }).props.onShow());
  await act(async () => renderer.update(<MainTabs navigation={navigation}
    route={{ params: { applePayReview: { uuid: 'apple-pay', profileId: 'profile' } } }} />));
  expect(loadApplePayReview).not.toHaveBeenCalled();
  await act(async () => button('Fechar assistente').props.onPress());
  expect(loadApplePayReview).toHaveBeenCalledWith('apple-pay', 'test-access', expect.anything());
  expect(renderer.root.findByType(CreditCardPurchaseDetailsScreen).props.uuid).toBe('apple-pay');
  const dialog = renderer.root.findAllByType(ConfirmationDialog).find(node => node.props.title === 'O que você comprou?');
  expect(dialog?.props.visible).toBe(true);
  expect(navigation.setParams).toHaveBeenCalledWith({ applePayReview: undefined });
});

test('assistente abre entrada de pergunta sem abrir a captura; microfone continua independente', async () => {
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => button('Pergunte ao ViKash').props.onPress());
  await act(async () => renderer.root.findByProps({ testID:'assistant-presentation' }).props.onShow());
  expect(renderer.root.findAllByProps({ testID: 'assistant-overlay' }).length).toBeGreaterThan(0);
  expect(useToast().showToast).not.toHaveBeenCalled();
  await act(async () => button('Fechar assistente').props.onPress());
  expect(renderer.root.findByType(VoiceDrawer).props.visible).toBe(false);
  expect(createTransaction).not.toHaveBeenCalled();
  await act(async () => button('Registrar por voz').props.onPress());
  expect(renderer.root.findByType(VoiceDrawer).props.visible).toBe(true);
  expect(useToast().showToast).not.toHaveBeenCalled();
});

test('detalhes abrem distribuição e recarregam cartão após PATCH bem sucedido', async () => {
  const card = { uuid: 'card', lastFourDigits: 32, creditLimit: 5000, availableLimit: 2800,
    unallocatedUsedLimit: 2200, initialCommittedAmount: 2200, closingDay: 3, dueDay: 10,
    financialInstitution: { id: 42, name: 'Inter' }, currentInvoiceUuid: null, invoices: [] };
  fetchCreditCards.mockResolvedValue([card]);
  fetchCreditCardDetails.mockResolvedValue(card);
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => button('Contas').props.onPress());
  await act(async () => button('Mostrar cartões').props.onPress());
  await act(async () => button('Abrir cartão Cartão final 0032').props.onPress());
  await act(async () => button('Distribuir valores iniciais nas faturas').props.onPress());
  expect(button('Continuar depois')).toBeTruthy();
  await act(async () => button('Adicionar fatura').props.onPress());
  const field = renderer.root.findAll(node => node.props.testID?.startsWith('initial-amount-') && node.props.onChangeText)[0];
  await act(async () => field.props.onChangeText('80000'));
  fetchCreditCardDetails.mockResolvedValue({ ...card, unallocatedUsedLimit: 1400 });
  await act(async () => button('Salvar distribuição').props.onPress());
  expect(distributeCreditCardInitialInvoices).toHaveBeenCalledWith('card', [expect.objectContaining({ initialAmount: 800 })], 'test-access');
  expect(labels()).toContain('Detalhes do cartão');
  expect(fetchCreditCardDetails).toHaveBeenCalledTimes(3);
});
beforeEach(() => {
  fetchDashboard.mockReset();
  fetchDashboard.mockResolvedValue({ totalBalance: 2000, incomes: 4200, expenses: 2200 });
  fetchTransactions.mockReset();
  fetchTransactions.mockResolvedValue({ rows: [], page: 0, hasNext: false });
  fetchTransactionDetails.mockReset();
  fetchCreditCardPurchaseDetails.mockReset();
  createCreditCard.mockReset();
  distributeCreditCardInitialInvoices.mockReset();
  updateCreditCard.mockReset();
  fetchCreditCards.mockReset();
  fetchCreditCards.mockResolvedValue([]);
  fetchCreditCardDetails.mockReset();
  fetchFinancialInstitutions.mockReset();
  fetchFinancialInstitutions.mockResolvedValue([{ id: 42, name: 'Inter', logoUrl: '/images/financial-institutions/inter.webp' }]);
  createTransaction.mockReset();
  updateTransaction.mockReset().mockResolvedValue(null);
  useToast().showToast.mockClear();
  fetchAccounts.mockReset();
  fetchAccounts.mockResolvedValue([]);
  fetchAccountDetails.mockReset();
  fetchDebts.mockReset().mockResolvedValue([]);
  createDebt.mockReset();
  payDebtInstallment.mockReset();
  updateDebt.mockReset();
  fetchCategories.mockReset();
  fetchCategories.mockResolvedValue({ defaultCategories: [{ name: 'Saúde', icon: 'health', color: 'sage' }, { name: 'Mercado', icon: 'basket', color: 'ochre' }], customCategories: [] });
});

test('cadastra uma dívida em andamento com descrição e registra a última parcela', async () => {
  const debt = {
    uuid: 'debt-id', creditor: 'Fulano', description: 'Empréstimo pessoal', totalAmount: 1400, version: 0,
    installmentCount: 3, paidInstallments: 2, installments: [{ number: 3, amount: 466.66, dueDate: '2099-03-10' }],
  };
  const wallet = { uuid: 'wallet-debt', description: 'Carteira', name: 'Carteira', type: 'CARTEIRA', balance: 1000 };
  const savings = { ...wallet, uuid: 'savings-debt', description: 'Reserva', name: 'Reserva', balance: 150 };
  fetchAccounts.mockResolvedValue([savings, wallet]);
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => button('Contas').props.onPress());
  expect(labels()).toContain('Dívidas');
  await act(async () => button('Mostrar cartões').props.onPress());
  expect(labels()).toContain('Dívidas');
  await act(async () => button('Nova dívida').props.onPress());
  const amountInput = renderer.root.findAllByType(TextInput).find(input => input.props.testID === 'debt-amount');
  expect(amountInput.props.autoComplete).toBe('off');
  expect(amountInput.props.importantForAutofill).toBe('no');
  await fillDebtField('debt-creditor', 'Fulano');
  await fillDebtField('debt-description', 'Empréstimo pessoal');
  await fillDebtField('debt-amount', '140000');
  await fillDebtField('debt-installment-count', '3');
  await fillDebtField('debt-paid-installments', '2');
  await fillDebtField('debt-next-due-date', '10032099');
  createDebt.mockRejectedValueOnce(new Error('Sem conexão')).mockImplementationOnce(async () => {
    fetchDebts.mockResolvedValue([debt]);
  });
  await act(async () => button('Salvar dívida').props.onPress());
  expect(labels()).toContain('Sem conexão');
  await act(async () => button('Salvar dívida').props.onPress());
  expect(createDebt).toHaveBeenNthCalledWith(2, {
    uuid: 'debt-id', creditor: 'Fulano', description: 'Empréstimo pessoal', totalAmount: 1400,
    installmentCount: 3, paidInstallments: 2, nextDueDate: '2099-03-10',
  }, 'test-access');
  expect(createDebt.mock.calls[0]).toEqual(createDebt.mock.calls[1]);
  await act(async () => button('Detalhes da dívida de Fulano').props.onPress());
  expect(labels()).toContain('Empréstimo pessoal');
  expect(labels()).toContain('Março 2099');
  expect(labels().flat().join('')).toContain('2 de 3 parcelas pagas');
  expect(labels()).toContain('R$\u00a0466,66');
  await act(async () => button('Pagar parcela: Fulano').props.onPress());
  const dialog = renderer.root.findAllByType(ConfirmationDialog).find(node => node.props.title === 'Pagar parcela?');
  expect(dialog.props.confirmDisabled).toBe(true);
  await act(async () => dialog.props.onConfirm());
  expect(payDebtInstallment).not.toHaveBeenCalled();
  expect(button('Pagar com Reserva')).toBeTruthy();
  await act(async () => button('Pagar com Carteira').props.onPress());
  expect(dialog.props.confirmDisabled).toBe(false);
  payDebtInstallment.mockRejectedValueOnce(new Error('Conexão interrompida')).mockImplementationOnce(async () => {
    fetchDebts.mockResolvedValue([{ ...debt, paidInstallments: 3, installments: [], hasRecordedPayments: true }]);
    fetchAccounts.mockResolvedValue([savings, { ...wallet, balance: 533.34 }]);
  });
  await act(async () => dialog.props.onConfirm());
  expect(dialog.props.error).toBe('Conexão interrompida');
  await act(async () => dialog.props.onConfirm());
  expect(payDebtInstallment).toHaveBeenCalledWith('debt-id', 3, { accountUuid: 'wallet-debt', version: 0 }, 'test-access');
  expect(labels()).toContain('Quitada');
  await act(async () => button('Mostrar contas').props.onPress());
  expect(labels()).toContain('R$\u00a0533,34');
  await act(async () => button('Editar dívida de Fulano').props.onPress());
  expect(debtField('debt-amount').props.editable).toBe(false);
  expect(debtField('debt-description').props.editable).toBe(true);
});

test('expande a dívida, edita o formulário preenchido e atualiza o gráfico e as parcelas', async () => {
  const debt = {
    uuid: 'debt-id', creditor: 'Fulano', description: 'Empréstimo pessoal', totalAmount: 900, version: 1,
    installmentCount: 3, paidInstallments: 1, installments: [
      { number: 2, amount: 300, dueDate: '2099-03-10' },
      { number: 3, amount: 300, dueDate: '2099-04-10' },
    ],
  };
  fetchDebts.mockResolvedValue([debt]);
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => button('Contas').props.onPress());
  expect(labels()).toContain('Progresso de pagamento');
  expect(labels()).toContain('A pagar por mês');
  expect(labels()).not.toContain('Empréstimo pessoal');
  const details = button('Detalhes da dívida de Fulano');
  expect(details.props.accessibilityState.expanded).toBe(false);
  await act(async () => details.props.onPress());
  expect(details.props.accessibilityState.expanded).toBe(true);
  expect(labels()).toContain('10/04/2099');
  await act(async () => button('Editar dívida de Fulano').props.onPress());
  expect(debtField('debt-description').props.value).toBe('Empréstimo pessoal');
  expect(debtField('debt-next-due-date').props.value).toBe('10/03/2099');
  await fillDebtField('debt-description', 'Compra parcelada');
  await fillDebtField('debt-amount', '120000');
  updateDebt.mockRejectedValueOnce(new Error('Sem conexão')).mockImplementationOnce(async () => {
    fetchDebts.mockResolvedValue([{ ...debt, description: 'Compra parcelada', totalAmount: 1200, version: 2,
      installments: debt.installments.map(item => ({ ...item, amount: 400 })) }]);
  });
  await act(async () => button('Salvar alterações').props.onPress());
  expect(labels()).toContain('Sem conexão');
  expect(debtField('debt-description').props.value).toBe('Compra parcelada');
  await act(async () => button('Salvar alterações').props.onPress());
  expect(updateDebt).toHaveBeenCalledWith('debt-id', {
    uuid: 'debt-id', creditor: 'Fulano', description: 'Compra parcelada', totalAmount: 1200,
    installmentCount: 3, paidInstallments: 1, nextDueDate: '2099-03-10', version: 1,
  }, 'test-access');
  expect(button('Detalhes da dívida de Fulano').props.accessibilityState.expanded).toBe(true);
  expect(labels()).toContain('Compra parcelada');
  expect(labels()).toContain('R$\u00a0800,00');
});

test('compartilha a consulta de dívidas entre o dashboard e Contas', async () => {
  fetchDebts.mockResolvedValue([{
    uuid: 'debt-dashboard', creditor: 'Loja', totalAmount: 100, installmentCount: 1,
    paidInstallments: 0, installments: [{ number: 1, amount: 100, dueDate: '2099-03-10' }],
  }]);
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  expect(renderer.root.findAllByProps({ testID: 'dashboard-debts' }).length).toBeGreaterThan(0);
  expect(fetchDebts).toHaveBeenCalledTimes(1);
  await act(async () => button('Abrir dívidas em Contas').props.onPress());
  expect(labels()).toContain('Loja');
  expect(fetchDebts).toHaveBeenCalledTimes(1);
});

function debtField(testID) {
  return renderer.root.findAll(node => node.props.testID === testID && node.props.onChangeText)[0];
}

async function fillDebtField(testID, value) {
  await act(async () => debtField(testID).props.onChangeText(value));
}

test.each(['android', 'ios'])('mantém só uma luz e isola a captura da barra no %s', async platform => {
  jest.replaceProperty(Platform, 'OS', platform);
  try {
    await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
    expect(renderer.root.findAllByType('AmbientLight')).toHaveLength(1);
    expect(renderer.root.findByType(DockBackdrop).findAllByType('AmbientLight'))
      .toHaveLength(platform === 'android' ? 0 : 1);
  } finally {
    jest.restoreAllMocks();
  }
});

test('header and logo stay mounted across tabs and are hidden only on forms and details', async () => {
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  const header = renderer.root.findByType(AppHeader);
  const logo = header.findByType(BrandLogo);
  // A captura contém apenas a tela. O header fica acima e não desfoca a si mesmo.
  expect(renderer.root.findByType(DockBackdrop).findAllByType(AppHeader)).toHaveLength(0);
  const headerContainer = () => renderer.root.findAll(node => node.props.testID === 'app-header')[0];
  for (const label of ['Extrato', 'Contas', 'Categorias', 'Início']) {
    await act(async () => button(label).props.onPress());
    expect(renderer.root.findByType(AppHeader)).toBe(header);
    expect(header.findByType(BrandLogo)).toBe(logo);
    expect(headerContainer().props.accessibilityElementsHidden).toBe(false);
  }
  await act(async () => button('Categorias').props.onPress());
  await act(async () => button('Criar categoria').props.onPress());
  expect(headerContainer().props.accessibilityElementsHidden).toBe(true);
  expect(renderer.root.findByType(AppHeader)).toBe(header);
  await act(async () => button('Voltar às categorias').props.onPress());
  expect(headerContainer().props.accessibilityElementsHidden).toBe(false);
});

test('avatar abre perfil em todas as abas e voltar preserva a tela e o header', async () => {
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  const header = renderer.root.findByType(AppHeader);
  for (const label of ['Início', 'Extrato', 'Contas', 'Categorias']) {
    await act(async () => button(label).props.onPress());
    await act(async () => button('Abrir perfis').props.onPress());
  await act(async () => button('Abrir meu perfil').props.onPress());
    expect(labels()).toContain('Meu perfil');
    expect(renderer.root.findAllByType(BottomNavigator)).toHaveLength(0);
    expect(renderer.root.findByType(AppHeader)).toBe(header);
    await act(async () => button('Voltar do perfil').props.onPress());
    expect(button(label).props.accessibilityState.selected).toBe(true);
  }
  // Início e o novo resumo de gastos das categorias consultam o período.
  expect(fetchDashboard).toHaveBeenCalledTimes(2);
  expect(fetchAccounts).toHaveBeenCalledTimes(1);
  expect(fetchCreditCards).toHaveBeenCalledTimes(1);
});

test('perfil conecta os dois formulários e cancelar retorna ao perfil', async () => {
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => button('Abrir perfis').props.onPress());
  await act(async () => button('Abrir meu perfil').props.onPress());
  await act(async () => button('Editar perfil').props.onPress());
  expect(renderer.root.findByType(EditProfileScreen).props.profile.name).toBe('Viktor Lucena');
  expect(renderer.root.findByType(EditProfileScreen).props.onSave).toEqual(expect.any(Function));
  await act(async () => button('Cancelar').props.onPress());
  expect(labels()).toContain('Meu perfil');
  await act(async () => button('Alterar senha').props.onPress());
  expect(renderer.root.findByType(ChangePasswordScreen).props.onSave).toEqual(expect.any(Function));
  expect(renderer.root.findAllByType(BottomNavigator)).toHaveLength(0);
  await act(async () => button('Voltar ao perfil').props.onPress());
  expect(labels()).toContain('Meu perfil');
  expect(fetchDashboard).toHaveBeenCalledTimes(1);
});

test('confirmacao envia transcricao com token e mostra sucesso somente depois de salvar', async () => {
  createTransaction.mockResolvedValue({ uuid: 'saved' });
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => renderer.root.findByType(BottomNavigator).props.onMicrophone());
  expect(createTransaction).not.toHaveBeenCalled();
  await act(async () => renderer.root.findByType(VoiceDrawer).props.onConfirm('Texto revisado'));
  expect(createTransaction).toHaveBeenCalledWith('Texto revisado', 'test-access');
  expect(useToast().showToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'success', title: 'Transação registrada!' }));
});

test('falha ao salvar permanece no drawer sem emitir toast', async () => {
  createTransaction.mockRejectedValue(new Error('Falha ao salvar'));
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => {
    await expect(renderer.root.findByType(VoiceDrawer).props.onConfirm('Texto revisado')).rejects.toThrow('Falha ao salvar');
  });
  expect(useToast().showToast).not.toHaveBeenCalled();
});
afterEach(async () => { if (renderer) { await act(async () => renderer.unmount()); } });
function button(label) { return renderer.root.findAll(node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0]; }
function labels() { return renderer.root.findAllByType(Text).map(node => node.props.children); }

test('contas só ativa o refresh nativo ao puxar, sem deslocar a tela no carregamento inicial', async () => {
  let resolveAccounts;
  let resolveCards;
  fetchAccounts.mockImplementation(() => new Promise(resolve => { resolveAccounts = resolve; }));
  fetchCreditCards.mockImplementation(() => new Promise(resolve => { resolveCards = resolve; }));
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => button('Contas').props.onPress());
  const refreshControl = () => renderer.root.findByType(RefreshControl);
  expect(refreshControl().props.refreshing).toBe(false);
  await act(async () => { resolveAccounts([]); resolveCards([]); });
  expect(refreshControl().props.refreshing).toBe(false);

  await act(async () => refreshControl().props.onRefresh());
  expect(fetchAccounts).toHaveBeenCalledTimes(2);
  expect(fetchCreditCards).toHaveBeenCalledTimes(2);
  expect(refreshControl().props.refreshing).toBe(true);
  await act(async () => resolveAccounts([]));
  expect(refreshControl().props.refreshing).toBe(true);
  await act(async () => resolveCards([]));
  expect(refreshControl().props.refreshing).toBe(false);
});

test('exclusão de categoria confirma, envia UUID e atualiza a lista', async () => {
  fetchCategories.mockResolvedValue({ defaultCategories: [], customCategories: [{ uuid: 'pet-uuid', name: 'Pets', icon: 'paw', color: 'blue' }] });
  const requests = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('Não deveria consultar API'));
  try {
    await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
    await act(async () => button('Categorias').props.onPress());
    await act(async () => renderer.root.findByType(SwipeableRow).props.onAction());
    fetchCategories.mockResolvedValue({ defaultCategories: [], customCategories: [] });
    await act(async () => renderer.root.findByType(ConfirmationDialog).props.onConfirm());
    expect(requests).not.toHaveBeenCalled();
    expect(deleteCategory).toHaveBeenCalledWith('pet-uuid', 'test-access');
    expect(button('Editar categoria Pets')).toBeUndefined();
    expect(useToast().showToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'success', message: 'Categoria excluída. Seus lançamentos foram preservados.' }));
    expect(renderer.root.findByType(ConfirmationDialog).props.visible).toBe(false);
  } finally { requests.mockRestore(); }
});

test('as quatro abas mudam o conteudo e mantem a barra com estado selecionado', async () => {
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  expect(labels()).toContain('Saldo total');
  for (const [tab, heading] of [['Extrato', 'Extrato'], ['Contas', 'Contas'], ['Categorias', 'Categorias'], ['Início', 'Saldo total']]) {
    await act(async () => button(tab).props.onPress());
    expect(labels()).toContain(heading);
    expect(button(tab).props.accessibilityState.selected).toBe(true);
    expect(renderer.root.findAllByType(BottomNavigator)).toHaveLength(1);
    expect(button('Registrar por voz')).toBeDefined();
  }
});

test('a home mantém navegação para extrato, contas e registro por voz na barra', async () => {
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => button('Extrato').props.onPress());
  expect(button('Extrato').props.accessibilityState.selected).toBe(true);
  await act(async () => button('Início').props.onPress());
  await act(async () => button('Contas').props.onPress());
  expect(button('Contas').props.accessibilityState.selected).toBe(true);
  await act(async () => button('Início').props.onPress());
  await act(async () => renderer.root.findByType(BottomNavigator).props.onMicrophone());
  expect(renderer.root.findByType(VoiceDrawer).props.visible).toBe(true);
  expect(createTransaction).not.toHaveBeenCalled();
});

test('alternar para cartoes esconde contas sem repetir consultas e permite voltar', async () => {
  fetchAccounts.mockResolvedValue([{ uuid: 'cash', description: 'Dinheiro', type: 'CARTEIRA', balance: 50 }]);
  fetchCreditCards.mockResolvedValue([{ uuid: 'card', lastFourDigits: 32, creditLimit: 5000, availableLimit: 4400 }]);
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => button('Contas').props.onPress());
  expect(labels()).toContain('Dinheiro');
  expect(labels()).not.toContain('Cartões de crédito');
  expect(labels()).not.toContain('Cartão final 0032');
  await act(async () => button('Mostrar cartões').props.onPress());
  expect(labels()).not.toContain('Dinheiro');
  expect(labels()).toContain('Cartão final 0032');
  expect(labels()).toContain('Todos os cartões');
  expect(button('Abrir detalhes de Cartão final 0032')).toBeTruthy();
  expect(button('Abrir cartão Cartão final 0032')).toBeTruthy();
  expect(button('Mostrar cartões').props['aria-selected']).toBe(true);
  expect(button('Contas').props.accessibilityState.selected).toBe(true);
  expect(fetchAccounts).toHaveBeenCalledTimes(1);
  expect(fetchCreditCards).toHaveBeenCalledTimes(1);
  await act(async () => button('Mostrar contas').props.onPress());
  expect(labels()).toContain('Dinheiro');
});

test('microfone abre e fecha drawer sem mudar a aba e informa captura indisponivel', async () => {
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => button('Extrato').props.onPress());
  await act(async () => button('Registrar por voz').props.onPress());
  expect(renderer.root.findByType(VoiceDrawer).props.visible).toBe(true);
  expect(renderer.root.findAllByType(BottomNavigator)).toHaveLength(0);
  expect(labels()).toContain('Transcrição indisponível neste dispositivo.');
  await act(async () => button('Fechar microfone').props.onPress());
  expect(renderer.root.findByType(VoiceDrawer).props.visible).toBe(false);
  expect(renderer.root.findByType(BottomNavigator).props.selected).toBe('Statement');
  expect(button('Extrato').props.accessibilityState.selected).toBe(true);
});

test('contas consulta ao abrir, soma saldo e abre o formulario direto pelo botao', async () => {
  fetchAccounts.mockResolvedValue([
    { uuid: 'one', description: 'Itaú', type: 'CONTA_CORRENTE', balance: 9350, financialInstitution: { id: 1, name: 'Itaú', logoUrl: '/images/financial-institutions/itau.webp' } },
    { uuid: 'two', description: 'Santander', type: 'POUPANCA', balance: 5500, financialInstitution: null },
    { uuid: 'three', description: 'Dinheiro', type: 'CARTEIRA', balance: 0, financialInstitution: null },
  ]);
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  expect(fetchAccounts).not.toHaveBeenCalled();
  await act(async () => button('Contas').props.onPress());
  expect(fetchAccounts).toHaveBeenCalledWith('test-access', expect.anything());
  expect(labels()).toContain('Itaú');
  expect(labels()).toContain('Carteira');
  const total = renderer.root.findAll(node => node.props.accessibilityLabel === 'Saldo total em contas')[0];
  expect(total.props.children.replace(/\s/g, '')).toBe('R$14.850,00');
  await act(async () => button('Nova conta').props.onPress());
  expect(labels()).toContain('Onde seu dinheiro fica?');
  expect(renderer.root.findAllByType(BottomNavigator)).toHaveLength(0);
  await act(async () => button('Voltar às contas').props.onPress());
  expect(fetchAccounts).toHaveBeenCalledTimes(2);
  await act(async () => button('Início').props.onPress());
  await act(async () => button('Contas').props.onPress());
  expect(fetchAccounts).toHaveBeenCalledTimes(3);
});

test('cartao valida dias, envia ID real e preserva dados na falha antes de voltar no sucesso', async () => {
  const requests = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('Não deveria consultar API'));
  try {
    await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
    await act(async () => button('Contas').props.onPress());
    await act(async () => button('Mostrar cartões').props.onPress());
    await act(async () => button('Novo cartão').props.onPress());
    expect(labels()).toContain('Seu cartão de crédito.');
    await act(async () => button('Criar cartão').props.onPress());
    expect(labels()).toContain('Informe os quatro últimos dígitos do cartão.');
    const input = label => renderer.root.findAll(node => node.props.accessibilityLabel === label && typeof node.props.onChangeText === 'function')[0];
    await act(async () => input('Últimos 4 dígitos').props.onChangeText('0032'));
    await act(async () => input('Limite de crédito').props.onChangeText('500000'));
    await act(async () => button('Selecionar instituição financeira').props.onPress());
    await act(async () => button('Inter').props.onPress());
    await act(async () => input('Fechamento').props.onChangeText('0'));
    await act(async () => input('Vencimento').props.onChangeText('32'));
    await act(async () => button('Criar cartão').props.onPress());
    expect(labels()).toContain('Informe um dia entre 1 e 31.');
    expect(useToast().showToast).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'warn' }));
    expect(createCreditCard).not.toHaveBeenCalled();
    await act(async () => input('Fechamento').props.onChangeText('1'));
    await act(async () => input('Vencimento').props.onChangeText('31'));
    createCreditCard.mockRejectedValueOnce(new Error('Falha de conexão'));
    await act(async () => button('Criar cartão').props.onPress());
    expect(createCreditCard).toHaveBeenCalledWith({ financialInstitutionId: 42, lastFourDigits: 32, creditLimit: 5000, availableLimit: 5000, closingDay: 1, dueDay: 31 }, 'test-access');
    expect(labels()).toContain('Falha de conexão');
    expect(input('Últimos 4 dígitos').props.value).toBe('0032');
    expect(requests).not.toHaveBeenCalled();
    createCreditCard.mockResolvedValueOnce({ uuid: 'saved-card' });
    await act(async () => button('Criar cartão').props.onPress());
    expect(useToast().showToast).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'success', title: 'Cartão criado!' }));
    expect(labels()).toContain('Contas');
  } finally { requests.mockRestore(); }
});

test('contas permite tentar novamente apos erro e mostra vazio sem mocks', async () => {
  fetchAccounts.mockRejectedValueOnce(new Error('Falha de conexão'));
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => button('Contas').props.onPress());
  expect(labels()).toContain('Falha de conexão');
  expect(labels()).not.toContain('Suas contas começam aqui');
  await act(async () => button('Tentar carregar contas novamente').props.onPress());
  expect(labels()).toContain('Suas contas começam aqui');
});

test('cartoes consultam dados reais, nao somam limite ao saldo e abrem os detalhes da fatura', async () => {
  fetchAccounts.mockResolvedValue([{ uuid: 'account', description: 'Minha conta', type: 'CONTA_CORRENTE', balance: 2000, financialInstitution: null }]);
  fetchCreditCards.mockResolvedValue([{ uuid: 'card', lastFourDigits: 32, creditLimit: 5000, availableLimit: 4400, financialInstitution: { name: 'Inter', logoUrl: '/images/financial-institutions/inter.webp' }, currentInvoice: { uuid: 'invoice', referenceMonth: '2026-10', closingDate: '2026-10-03', dueDate: '2026-10-10', status: 'OPEN', total: 600 } }]);
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  expect(fetchCreditCards).not.toHaveBeenCalled();
  await act(async () => button('Contas').props.onPress());
  expect(fetchCreditCards).toHaveBeenCalledWith('test-access', expect.anything());
  expect(labels()).toContain('Contas e cartões');
  const total = renderer.root.findAll(node => node.props.accessibilityLabel === 'Saldo total em contas')[0];
  expect(total.props.children.replace(/\s/g, '')).toBe('R$2.000,00');
  fetchCreditCardDetails.mockResolvedValue({ uuid: 'card', lastFourDigits: 32, creditLimit: 5000, availableLimit: 4400, closingDay: 3, dueDay: 10, financialInstitution: { name: 'Inter' }, currentInvoiceUuid: 'invoice', invoices: [{ uuid: 'invoice', referenceMonth: '2026-10', total: 600, status: 'OPEN', closingDate: '2026-10-03', dueDate: '2026-10-10' }] });
  await act(async () => button('Mostrar cartões').props.onPress());
  await act(async () => button('Abrir cartão Cartão final 0032').props.onPress());
  expect(fetchCreditCardDetails).toHaveBeenCalledWith('card', 'test-access', expect.anything());
  expect(labels()).toContain('Detalhes do cartão');
  expect(labels()).toContain('Compras da fatura');
  await act(async () => button('Voltar para contas e cartões').props.onPress());
  await act(async () => renderer.root.findByType(VoiceDrawer).props.onConfirm('Comprei no crédito'));
  expect(fetchCreditCards).toHaveBeenCalledTimes(3);
});

test('cartao da pilha da Home abre sua fatura selecionada', async () => {
  fetchDashboard.mockResolvedValue({ totalBalance: 2000, incomes: 0, expenses: 0, creditCards: [{ uuid: 'card', lastFourDigits: 32, creditLimit: 5000, availableLimit: 4000, currentInvoice: { uuid: 'november', total: 800, dueDate: '2026-11-10', status: 'OPEN' } }] });
  fetchCreditCardDetails.mockResolvedValue({ uuid: 'card', lastFourDigits: 32, creditLimit: 5000, availableLimit: 4000, closingDay: 3, dueDay: 10, currentInvoiceUuid: 'october', invoices: [
    { uuid: 'october', referenceMonth: '2026-10', total: 200, status: 'OPEN', closingDate: '2026-10-03', dueDate: '2026-10-10' },
    { uuid: 'november', referenceMonth: '2026-11', total: 800, status: 'OPEN', closingDate: '2026-11-03', dueDate: '2026-11-10' },
  ] });
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  expect(fetchCreditCards).not.toHaveBeenCalled();
  await act(async () => button('Ver fatura de Cartão final 0032').props.onPress());
  expect(fetchCreditCardDetails).toHaveBeenCalledWith('card', 'test-access', expect.anything());
  expect(button('Fatura Nov 2026').props.accessibilityState.selected).toBe(true);
  await act(async () => button('Voltar para contas e cartões').props.onPress());
  expect(labels()).toContain('Contas e cartões');
});

test('conta da Home abre seus detalhes por UUID sem consultar novamente a listagem', async () => {
  const account = { uuid: 'home-account', description: 'Minha conta Inter', type: 'CONTA_CORRENTE', balance: 2000, financialInstitution: { id: 42, name: 'Inter' } };
  fetchDashboard.mockResolvedValue({ totalBalance: 2000, incomes: 0, expenses: 0, accounts: [account] });
  fetchAccountDetails.mockResolvedValue(account);
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  expect(fetchAccounts).not.toHaveBeenCalled();
  await act(async () => button('Abrir conta Minha conta Inter').props.onPress());
  expect(fetchAccountDetails).toHaveBeenCalledWith('home-account', 'test-access', expect.anything());
  expect(labels()).toContain('Detalhes da conta');
  expect(renderer.root.findAll(node => node.props.testID === 'app-header')[0].props.accessibilityElementsHidden).toBe(true);
  expect(labels()).toContain('Transações da conta');
  expect(fetchAccounts).not.toHaveBeenCalled();
  await act(async () => button('Voltar para contas e cartões').props.onPress());
  expect(labels()).toContain('Contas e cartões');
  expect(renderer.root.findAll(node => node.props.testID === 'app-header')[0].props.accessibilityElementsHidden).toBe(false);
});

test('movimentacao recente abre detalhes e retorna para Home sem recarregar o dashboard', async () => {
  fetchDashboard.mockResolvedValue({ totalBalance: 2000, incomes: 0, expenses: 50, recentTransactions: [
    { id: 'recent', description: 'Farmácia', amount: 50, type: 'EXPENSE', date: '2026-10-06', payment: 'Pix', account: 'Inter' },
  ] });
  fetchTransactionDetails.mockResolvedValue({ uuid: 'recent', description: 'Farmácia', amount: 50, occurredAt: '2026-10-06T12:00:00', type: 'EXPENSE', paymentMethod: 'PIX', account: { description: 'Inter' } });
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  expect(fetchTransactions).not.toHaveBeenCalled();
  await act(async () => button('Abrir lançamento Farmácia').props.onPress());
  expect(fetchTransactionDetails).toHaveBeenCalledWith('recent', 'test-access', expect.anything());
  await act(async () => button('Voltar à lista').props.onPress());
  expect(labels()).toContain('Movimentações recentes');
  expect(fetchDashboard).toHaveBeenCalledTimes(1);
  await act(async () => button('Ver extrato').props.onPress());
  expect(labels()).toContain('Extrato');
  expect(fetchTransactions).toHaveBeenCalledTimes(1);
});

test('lapis abre cartao preenchido e atualiza sem criar outro cartao', async () => {
  const card = { uuid: 'card', lastFourDigits: 32, creditLimit: 5000, availableLimit: 5000, closingDay: 3, dueDay: 10, financialInstitution: { id: 42, name: 'Inter' }, currentInvoice: null, invoices: [] };
  fetchCreditCards.mockResolvedValue([card]);
  fetchCreditCardDetails.mockResolvedValue(card);
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => button('Contas').props.onPress());
  await act(async () => button('Mostrar cartões').props.onPress());
  await act(async () => button('Abrir cartão Cartão final 0032').props.onPress());
  await act(async () => button('Editar cartão').props.onPress());
  expect(labels()).toContain('Editar seu cartão.');
  const input = label => renderer.root.findAll(node => node.props.accessibilityLabel === label && typeof node.props.onChangeText === 'function')[0];
  expect(input('Últimos 4 dígitos').props.value).toBe('0032');
  expect(input('Fechamento').props.value).toBe('3');
  expect(input('Vencimento').props.value).toBe('10');
  await act(async () => input('Últimos 4 dígitos').props.onChangeText('1234'));
  updateCreditCard.mockRejectedValueOnce(new Error('Falha ao atualizar'));
  await act(async () => button('Salvar alterações').props.onPress());
  expect(input('Últimos 4 dígitos').props.value).toBe('1234');
  updateCreditCard.mockResolvedValueOnce({ ...card, lastFourDigits: 1234 });
  fetchCreditCardDetails.mockResolvedValue({ ...card, lastFourDigits: 1234 });
  await act(async () => button('Salvar alterações').props.onPress());
  expect(updateCreditCard).toHaveBeenLastCalledWith('card', { lastFourDigits: 1234, financialInstitutionId: 42, creditLimit: 5000, closingDay: 3, dueDay: 10 }, 'test-access');
  expect(createCreditCard).not.toHaveBeenCalled();
  expect(labels()).toContain('Detalhes do cartão');
  expect(labels()).toContain('Cartão final 1234');
});

test('tocar conta abre o mesmo formulario preenchido usando dados do GET', async () => {
  const account = { uuid: 'one', description: 'Conta do dia a dia', type: 'CONTA_CORRENTE', balance: 9350, financialInstitution: { id: 42, name: 'Itaú', logoUrl: '/images/financial-institutions/itau.webp' } };
  fetchAccounts.mockResolvedValue([account]);
  fetchAccountDetails.mockResolvedValue(account);
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => button('Contas').props.onPress());
  await act(async () => button('Abrir conta Conta do dia a dia').props.onPress());
  expect(fetchAccountDetails).toHaveBeenCalledWith('one', 'test-access', expect.anything());
  expect(labels()).toContain('Detalhes da conta');
  expect(labels()).toContain('Transações da conta');
  await act(async () => button('Editar conta').props.onPress());
  expect(labels()).toContain('Editar sua conta.');
  const input = renderer.root.findAll(node => node.props.testID === 'account-name' && typeof node.props.onChangeText === 'function')[0];
  expect(input.props.value).toBe('Conta do dia a dia');
  expect(button('Salvar alterações').props.disabled).toBe(false);
  await act(async () => button('Voltar às contas').props.onPress());
  expect(labels()).toContain('Detalhes da conta');
  await act(async () => button('Voltar para contas e cartões').props.onPress());
  expect(fetchAccounts).toHaveBeenCalledTimes(2);
});

test('cria e edita categoria pela API usando UUID e consulta novamente a listagem', async () => {
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => button('Categorias').props.onPress());
  await act(async () => button('Criar categoria').props.onPress());
  await act(async () => button('Criar categoria').props.onPress());
  expect(labels()).toContain('Informe um nome com pelo menos 2 caracteres.');
  const input = label => renderer.root.findAll(node => node.props.accessibilityLabel === label && typeof node.props.onChangeText === 'function')[0];
  await act(async () => input('Nome da categoria').props.onChangeText('Pets'));
  expect(button('Ícone').props.accessibilityState.expanded).toBe(false);
  expect(button('Cor').props.accessibilityState.expanded).toBe(false);
  await act(async () => button('Ícone').props.onPress());
  expect(button('Ícone').props.accessibilityState.expanded).toBe(true);
  await act(async () => button('Pets').props.onPress());
  expect(button('Ícone').props.accessibilityState.expanded).toBe(false);
  await act(async () => button('Cor').props.onPress());
  await act(async () => button('Azul').props.onPress());
  expect(button('Cor').props.accessibilityState.expanded).toBe(false);
  fetchCategories.mockResolvedValue({ defaultCategories: [{ name: 'Saúde', icon: 'health', color: 'sage' }, { name: 'Mercado', icon: 'basket', color: 'ochre' }], customCategories: [{ uuid: 'a446ab36-bd34-42db-a899-cb5ddab93f09', name: 'Pets', icon: 'paw', color: 'blue' }] });
  await act(async () => button('Criar categoria').props.onPress());
  expect(labels()).toContain('Pets');
  expect(createCategory).toHaveBeenCalledWith({ name: 'Pets', icon: 'paw', color: 'blue' }, 'test-access');
  await act(async () => button('Editar categoria Pets').props.onPress());
  expect(input('Nome da categoria').props.value).toBe('Pets');
  await act(async () => button('Ícone').props.onPress());
  expect(button('Pets').props.accessibilityState.selected).toBe(true);
  await act(async () => button('Pets').props.onPress());
  await act(async () => button('Cor').props.onPress());
  expect(button('Azul').props.accessibilityState.selected).toBe(true);
  await act(async () => button('Azul').props.onPress());
  await act(async () => input('Nome da categoria').props.onChangeText('Saude'));
  await act(async () => button('Salvar categoria').props.onPress());
  expect(labels()).toContain('Já existe uma categoria com esse nome.');
  await act(async () => input('Nome da categoria').props.onChangeText('Meus pets'));
  updateCategory.mockRejectedValueOnce(new Error('Falha ao atualizar'));
  await act(async () => button('Salvar categoria').props.onPress());
  expect(labels()).toContain('Falha ao atualizar');
  expect(input('Nome da categoria').props.value).toBe('Meus pets');
  fetchCategories.mockResolvedValue({ defaultCategories: [{ name: 'Saúde', icon: 'health', color: 'sage' }, { name: 'Mercado', icon: 'basket', color: 'ochre' }], customCategories: [{ uuid: 'a446ab36-bd34-42db-a899-cb5ddab93f09', name: 'Meus pets', icon: 'paw', color: 'blue' }] });
  await act(async () => button('Salvar categoria').props.onPress());
  expect(updateCategory).toHaveBeenCalledWith('a446ab36-bd34-42db-a899-cb5ddab93f09', { name: 'Meus pets', icon: 'paw', color: 'blue' }, 'test-access');
  expect(useToast().showToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'success', title: 'Categoria atualizada!' }));
  await act(async () => input('Buscar categoria').props.onChangeText('PETS'));
  expect(labels()).toContain('Meus pets');
  expect(labels()).not.toContain('Mercado');
  await act(async () => input('Buscar categoria').props.onChangeText('saude'));
  expect(labels()).toContain('Saúde');
  expect(labels()).not.toContain('Pets');
});

test('falha de rede mantem o formulario aberto com os dados para tentar novamente', async () => {
  createCategory.mockRejectedValueOnce(new Error('Falha de conexão'));
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => button('Categorias').props.onPress());
  await act(async () => button('Criar categoria').props.onPress());
  const input = renderer.root.findAll(node => node.props.accessibilityLabel === 'Nome da categoria' && typeof node.props.onChangeText === 'function')[0];
  await act(async () => input.props.onChangeText('Viagens'));
  await act(async () => button('Criar categoria').props.onPress());
  expect(labels()).toContain('Falha de conexão');
  expect(useToast().showToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', message: 'Falha de conexão' }));
  expect(labels()).toContain('Nova categoria');
  fetchCategories.mockResolvedValue({ defaultCategories: [], customCategories: [{ name: 'Viagens', icon: 'paw', color: 'sage' }] });
  await act(async () => button('Criar categoria').props.onPress());
  expect(labels()).toContain('Viagens');
  expect(labels()).not.toContain('Nova categoria');
});

test('resposta do POST nao entra na lista quando GET nao retorna a categoria', async () => {
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => button('Categorias').props.onPress());
  await act(async () => button('Criar categoria').props.onPress());
  const input = renderer.root.findAll(node => node.props.accessibilityLabel === 'Nome da categoria' && typeof node.props.onChangeText === 'function')[0];
  await act(async () => input.props.onChangeText('Nao consultada'));
  await act(async () => button('Criar categoria').props.onPress());
  expect(labels()).not.toContain('Nao consultada');
  expect(fetchCategories).toHaveBeenCalledTimes(2);
});

test('falha da consulta mostra erro sem categorias padrao locais', async () => {
  fetchCategories.mockRejectedValueOnce(new Error('Consulta indisponível'));
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => button('Categorias').props.onPress());
  expect(labels()).toContain('Consulta indisponível');
  expect(labels()).not.toContain('Saúde');
  expect(labels()).not.toContain('Mercado');
});

test('clique no extrato consulta detalhes por UUID e voltar preserva a lista sem novo GET', async () => {
  const today = new Date();
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  fetchTransactions.mockResolvedValue({ rows: [{ id: 'transaction', description: 'Pix no mercado', amount: 350, date, type: 'EXPENSE', payment: 'Pix' }], page: 0, hasNext: false });
  fetchTransactionDetails.mockResolvedValue({ uuid: 'transaction', description: 'Pix no mercado', amount: 350, occurredAt: `${date}T15:07:00`, type: 'EXPENSE', paymentMethod: 'PIX', account: { description: 'Mercado Pago' } });
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => button('Extrato').props.onPress());
  expect(fetchTransactionDetails).not.toHaveBeenCalled();
  await act(async () => button('Abrir lançamento Pix no mercado').props.onPress());
  expect(renderer.root.findByType(TransactionDetailsScreen).props.uuid).toBe('transaction');
  expect(fetchTransactionDetails).toHaveBeenCalledWith('transaction', 'test-access', expect.anything());
  await act(async () => button('Voltar à lista').props.onPress());
  expect(renderer.root.findAllByType(TransactionDetailsScreen)).toHaveLength(0);
  expect(fetchTransactions).toHaveBeenCalledTimes(1);
});

test('clique na parcela usa UUID da compra e abre a fatura escolhida nos detalhes', async () => {
  fetchCreditCards.mockResolvedValue([{ uuid: 'card', lastFourDigits: 32, creditLimit: 5000, availableLimit: 4000 }]);
  fetchCreditCardDetails.mockResolvedValue({ uuid: 'card', lastFourDigits: 32, creditLimit: 5000, availableLimit: 4000, closingDay: 3, dueDay: 10, currentInvoiceUuid: 'october', invoices: [
    { uuid: 'october', referenceMonth: '2026-10', total: 500, status: 'OPEN', closingDate: '2026-10-03', dueDate: '2026-10-10' },
    { uuid: 'november', referenceMonth: '2026-11', total: 500, status: 'OPEN', closingDate: '2026-11-03', dueDate: '2026-11-10' },
  ] });
  fetchTransactions.mockResolvedValue({ rows: [{ id: 'installment', purchaseUuid: 'purchase', description: 'Televisão', amount: 500, date: '2026-10-04', type: 'EXPENSE', payment: 'Crédito', installmentCount: 2, installmentNumber: 1 }], page: 0, hasNext: false });
  fetchCreditCardPurchaseDetails.mockResolvedValue({ uuid: 'purchase', description: 'Televisão', amount: 1000, occurredAt: '2026-10-04T19:30:00', creditCard: { uuid: 'card', lastFourDigits: 32 }, installmentCount: 2, installments: [
    { uuid: 'first', installmentNumber: 1, amount: 500, creditCardInvoiceUuid: 'october', referenceMonth: '2026-10', status: 'OPEN' },
    { uuid: 'second', installmentNumber: 2, amount: 500, creditCardInvoiceUuid: 'november', referenceMonth: '2026-11', status: 'OPEN' },
  ] });
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => button('Contas').props.onPress());
  await act(async () => button('Mostrar cartões').props.onPress());
  await act(async () => button('Abrir cartão Cartão final 0032').props.onPress());
  expect(fetchCreditCardPurchaseDetails).not.toHaveBeenCalled();
  await act(async () => button('Abrir lançamento Televisão').props.onPress());
  expect(renderer.root.findByType(CreditCardPurchaseDetailsScreen).props.uuid).toBe('purchase');
  expect(fetchCreditCardPurchaseDetails).toHaveBeenCalledWith('purchase', 'test-access', expect.anything());
  await act(async () => button('Abrir fatura Novembro 2026').props.onPress());
  expect(renderer.root.findAllByType(CreditCardPurchaseDetailsScreen)).toHaveLength(0);
  expect(button('Fatura Nov 2026').props.accessibilityState.selected).toBe(true);
});


test('deleting a transaction detail closes it and refreshes statement, accounts and dashboard', async () => {
  const today = new Date();
  const date = new Date(today.getFullYear(), today.getMonth(), 9).toISOString().slice(0, 10);
  const row = { id: 'delete-row', uuid: 'delete-row', description: 'Farmácia', amount: 50, type: 'EXPENSE', date, payment: 'Pix', account: 'Inter', color: 'mint', icon: 'plus' };
  fetchTransactions.mockResolvedValue({ rows: [row], page: 0, hasNext: false });
  fetchTransactionDetails.mockResolvedValue({ ...row, occurredAt: `${date}T12:00:00`, paymentMethod: 'PIX', account: { uuid: 'account', description: 'Inter' } });
  deleteTransaction.mockResolvedValueOnce();
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => button('Extrato').props.onPress());
  await act(async () => renderer.root.findByType(SwipeableRow).props.onPress());
  expect(renderer.root.findAllByType(TransactionDetailsScreen)).toHaveLength(1);
  await act(async () => button('Excluir transação').props.onPress());
  const confirmation = renderer.root.findByType(TransactionDetailsScreen).findByType(ConfirmationDialog);
  fetchTransactions.mockResolvedValue({ rows: [], page: 0, hasNext: false });
  fetchAccounts.mockResolvedValue([{ uuid: 'account', description: 'Inter', balance: 2050, type: 'CARTEIRA' }]);
  fetchDashboard.mockResolvedValue({ totalBalance: 2050, incomes: 4200, expenses: 2150 });
  await act(async () => confirmation.props.onConfirm());
  expect(deleteTransaction).toHaveBeenLastCalledWith('delete-row', 'test-access');
  expect(renderer.root.findAllByType(TransactionDetailsScreen)).toHaveLength(0);
  expect(renderer.root.findAllByType(SwipeableRow)).toHaveLength(0);
  expect(fetchTransactions).toHaveBeenLastCalledWith('test-access', 0, expect.anything());
  await act(async () => button('Início').props.onPress());
  expect(fetchDashboard).toHaveBeenCalledTimes(2);
  await act(async () => button('Contas').props.onPress());
  expect(labels()).toContain('Inter');
});

test('editar lançamento abre formulário preenchido, salva e atualiza extrato e dashboard', async () => {
  const today = new Date();
  const date = new Date(today.getFullYear(), today.getMonth(), 12).toISOString().slice(0, 10);
  const row = { id: 'entry', description: 'Mercado', amount: 50, type: 'EXPENSE', date, payment: 'Pix' };
  fetchTransactions.mockResolvedValue({ rows: [row], page: 0, hasNext: false });
  fetchTransactionDetails.mockResolvedValue({ ...row, uuid: 'entry', occurredAt: `${date}T12:00:00`, paymentMethod: 'PIX', account: { uuid: 'account', description: 'Inter' } });
  fetchAccounts.mockResolvedValue([{ uuid: 'account', description: 'Inter', balance: 1950, type: 'CARTEIRA' }]);
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  await act(async () => button('Extrato').props.onPress());
  await act(async () => renderer.root.findByType(SwipeableRow).props.onPress());
  await act(async () => button('Editar transação').props.onPress());
  expect(renderer.root.findAllByType(BottomNavigator)).toHaveLength(0);
  const input = renderer.root.findAll(node => node.props.testID === 'edit-entry-description' && node.props.onChangeText)[0];
  expect(input.props.value).toBe('Mercado');
  await act(async () => input.props.onChangeText('Mercado corrigido'));
  fetchTransactions.mockResolvedValue({ rows: [{ ...row, description: 'Mercado corrigido' }], page: 0, hasNext: false });
  await act(async () => button('Salvar alterações').props.onPress());
  expect(updateTransaction).toHaveBeenCalledWith('entry', expect.objectContaining({ description: 'Mercado corrigido', accountUuid: 'account', creditCardUuid: null }), 'test-access', false);
  expect(renderer.root.findAllByType(TransactionDetailsScreen)).toHaveLength(0);
  expect(renderer.root.findAllByType(BottomNavigator)).toHaveLength(1);
  expect(labels()).toContain('Mercado corrigido');
  await act(async () => button('Início').props.onPress());
  expect(fetchDashboard).toHaveBeenCalledTimes(2);
});


test('abrir e fechar drawers não recalcula o dashboard que continua atrás deles', async () => {
  const dashboard = jest.spyOn(require('../src/hooks/useDashboard'), 'default');
  await act(async () => { renderer = TestRenderer.create(<MainTabs />); });
  const renders = dashboard.mock.calls.length;
  await act(async () => renderer.root.findByType(AppHeader).props.onOpenProfile());
  expect(dashboard).toHaveBeenCalledTimes(renders);
  await act(async () => renderer.root.findByType(require('../src/components/ProfileSwitcherDrawer').default).props.onClose());
  expect(dashboard).toHaveBeenCalledTimes(renders);
  await act(async () => button('Registrar por voz').props.onPress());
  expect(dashboard).toHaveBeenCalledTimes(renders);
  await act(async () => button('Fechar microfone').props.onPress());
  expect(dashboard).toHaveBeenCalledTimes(renders);
});

test('o dock só é ocultado quando a superfície nativa já assumiu o botão', async () => {
  await act(async()=>{renderer=TestRenderer.create(<MainTabs/>);});
  await act(async()=>button('Pergunte ao ViKash').props.onPress());
  expect(renderer.root.findByType(BottomNavigator).props.assistantOpen).toBe(false);
  await act(async()=>renderer.root.findByType(AssistantExperience).props.onDockCovered());
  expect(renderer.root.findByType(BottomNavigator).props.assistantOpen).toBe(true);
  await act(async()=>renderer.root.findByType(AssistantExperience).props.onClose());
  expect(renderer.root.findByType(BottomNavigator).props.assistantOpen).toBe(false);
});
