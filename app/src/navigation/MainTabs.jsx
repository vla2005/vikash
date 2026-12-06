import { createAssistantStartupTrace } from '../utils/assistantStartup';
import { assistantDockAnchor, measureAssistantNode } from '../utils/assistantMotion';
import runSceneUpdate from '../utils/runSceneUpdate';
import { ThemeVariant, useTheme, useThemeStyles } from '../contexts/ThemeContext';
import AmbientLight from '../components/silver/AmbientLight';
import { header } from '../theme/silver';
import DockProvider from '../components/silver/DockProvider';
import DockBackdrop from '../components/silver/DockBackdrop';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  BackHandler,
  Platform,
  StatusBar,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import HomeScreen from '../screens/HomeScreen';
import StatementScreen from '../screens/StatementScreen';
import CategoriesScreen from '../screens/CategoriesScreen';
import CategoryFormScreen from '../screens/CategoryFormScreen';
import AccountsScreen from '../screens/AccountsScreen';
import CreateAccountScreen from '../screens/CreateAccountScreen';
import DebtFormScreen from '../screens/DebtFormScreen';
import CreateCreditCardScreen from '../screens/CreateCreditCardScreen';
import CreditCardDetailsScreen from '../screens/CreditCardDetailsScreen';
import CreditCardInitialInvoicesScreen from '../screens/CreditCardInitialInvoicesScreen';
import AccountDetailsScreen from '../screens/AccountDetailsScreen';
import TransactionDetailsScreen from '../screens/TransactionDetailsScreen';
import CreditCardPurchaseDetailsScreen from '../screens/CreditCardPurchaseDetailsScreen';
import EditTransactionScreen from '../screens/EditTransactionScreen';
import ProfileScreen from '../screens/ProfileScreen';
import EditProfileScreen from '../screens/EditProfileScreen';
import ChangePasswordScreen from '../screens/ChangePasswordScreen';
import ForgotPasswordScreen from '../screens/ForgotPasswordScreen';
import { useOnboarding } from '../contexts/OnboardingContext';
import useCategories from '../hooks/useCategories';
import useAccounts from '../hooks/useAccounts';
import useDebts from '../hooks/useDebts';
import useCreditCards from '../hooks/useCreditCards';
import useToast from '../hooks/useToast';
import BottomNavigator from '../components/BottomNavigator';
import FloatingAppHeader from '../components/silver/FloatingAppHeader';
import ProfileSwitcherDrawer from '../components/ProfileSwitcherDrawer';
import VoiceDrawer from '../components/VoiceDrawer';
import AssistantExperience from '../components/assistant/AssistantExperience';
import ScreenTransition from '../components/ScreenTransition';
import { createTransaction } from '../services/transactions';
import { subscribeFinancialChanges } from '../services/financialChanges';
import { voiceEntryNative } from '../services/voiceEntryNative';

export default function MainTabs({ navigation, route }) {
  const styles = useThemeStyles(createStyles);
  const { colors, scheme } = useTheme();
  const [selected, setSelected] = useState('Home');
  const [revealDebts, setRevealDebts] = useState(false);
  const [voiceVisible, setVoiceVisible] = useState(false);
  const [startupTrace,setStartupTrace]=useState(null);
  const [assistantVisible, setAssistantVisible] = useState(false);
  const appFrame = useRef(null), assistantButton = useRef(null);
  const measureAssistantDock = useCallback(async () => {
    const [rect,viewport] = await Promise.all([measureAssistantNode(assistantButton.current),measureAssistantNode(appFrame.current)]);
    return assistantDockAnchor(rect,viewport);
  },[]);
  const [assistantCovered,setAssistantCovered] = useState(false);
  const coverAssistantDock = useCallback(() => setAssistantCovered(true),[]);
  const closeAssistant = useCallback(() => {setAssistantVisible(false);setAssistantCovered(false);},[]);
  const [assistantOrigin, setAssistantOrigin] = useState(null);
  const openAssistant = useCallback(async node => {
    const trace=createAssistantStartupTrace(Platform.OS);
    assistantButton.current=node;
    const anchor=await measureAssistantDock();
    trace?.mark('dock-measured');
    setStartupTrace(trace);
    setAssistantCovered(false);
    setAssistantOrigin(anchor);
    setAssistantVisible(true);
  }, [measureAssistantDock]);
  const [profileVisible, setProfileVisible] = useState(false);
  const [profilesVisible, setProfilesVisible] = useState(false);
  const [profileForm, setProfileForm] = useState(null);
  const [accountForm, setAccountForm] = useState(null);
  const [expandedDebt, setExpandedDebt] = useState(null);
  const debtSaving = useRef(false);
  const [cardUuid, setCardUuid] = useState(null);
  const [initialBalanceUuid, setInitialBalanceUuid] = useState(null);
  const [cardRevision, setCardRevision] = useState(0);
  const [accountUuid, setAccountUuid] = useState(null);
  const [accountRevision, setAccountRevision] = useState(0);
  const [dashboardRevision, setDashboardRevision] = useState(0);
  const [statementRevision, setStatementRevision] = useState(0);
  const [itemDetails, setItemDetails] = useState(null);
  const [itemEdit, setItemEdit] = useState(null);
  const [itemSaving, setItemSaving] = useState(false);
  const [invoiceToOpen, setInvoiceToOpen] = useState(null);
  const { showToast } = useToast();
  const onboarding = useOnboarding();
  const isAndroid = Platform.OS === 'android';
  const [visitedTabs, setVisitedTabs] = useState({ Home: true });
  useEffect(() => {
    if (isAndroid) {
      setVisitedTabs(prev =>
        prev[selected] ? prev : { ...prev, [selected]: true },
      );
    }
  }, [isAndroid, selected]);
  const [categoryForm, setCategoryForm] = useState(null);
  const categoriesActive = isAndroid
    ? !!(visitedTabs.Categories || selected === 'Categories')
    : selected === 'Categories';
  const accountsActive =
    (isAndroid
      ? !!(visitedTabs.AccountManagement || selected === 'AccountManagement')
      : selected === 'AccountManagement') &&
    !accountForm &&
    !cardUuid &&
    !accountUuid;
  const {
    categories,
    defaultCategories,
    loading,
    error,
    retry,
    saving,
    saveCategory: persistCategory,
    removeCategory,
  } = useCategories(onboarding?.session?.accessToken, categoriesActive);
  const accountList = useAccounts(
    onboarding?.session?.accessToken,
    accountsActive,
  );
  const cardList = useCreditCards(
    onboarding?.session?.accessToken,
    accountsActive,
  );
  const debtList = useDebts(onboarding?.session?.accessToken, selected === 'Home' || accountsActive);
  const retryAccounts = accountList.retry;
  const retryCards = cardList.retry;
  const retryDebts = debtList.retry;
  const insets = useSafeAreaInsets();
  const showAppHeader =
    !profileVisible &&
    !itemDetails &&
    !(
      selected === 'AccountManagement' &&
      (accountForm || cardUuid || accountUuid)
    ) &&
    !(selected === 'Categories' && categoryForm);
  const backState = useRef(null);
  backState.current = {
    selected,
    categoryForm,
    accountForm,
    cardUuid,
    accountUuid,
    itemDetails,
    itemEdit,
    itemSaving,
    profileVisible,
    profileForm,
    initialBalanceUuid,
  };
  useEffect(() => {
    if (Platform.OS !== 'android') {
      return undefined;
    }
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        const current = backState.current;
        if (!current) {
          return false;
        }
        if (current.profileVisible && current.profileForm) {
          setProfileForm(null);
          return true;
        }
        if (current.profileVisible) {
          setProfileVisible(false);
          return true;
        }
        if (current.itemEdit) {
          if (!current.itemSaving) {
            setItemEdit(null);
          }
          return true;
        }
        if (current.itemDetails) {
          setItemDetails(null);
          return true;
        }
        if (current.initialBalanceUuid) {
          return false;
        }
        if (current.accountForm) {
          if (!debtSaving.current) {
            setAccountForm(null);
          }
          return true;
        }
        if (current.cardUuid) {
          setCardUuid(null);
          return true;
        }
        if (current.accountUuid) {
          setAccountUuid(null);
          return true;
        }
        if (current.categoryForm) {
          setCategoryForm(null);
          return true;
        }
        if (current.selected === 'Home') {
          return false;
        }
        setRevealDebts(false);
        setSelected('Home');
        return true;
      },
    );
    return () => subscription.remove();
  }, []);
  const openDetails = useCallback((row, invoiceUuid) => {
    runSceneUpdate(() => {
      setInvoiceToOpen(null);
      setItemDetails({
        uuid: row.purchaseUuid || row.id,
        purchase: !!row.purchaseUuid,
        invoiceUuid,
      });
    });
  }, []);
  const refreshFinancialData = useCallback(() => {
    setDashboardRevision(value => value + 1);
    setStatementRevision(value => value + 1);
    setCardRevision(value => value + 1);
    setAccountRevision(value => value + 1);
    retryAccounts();
    retryCards();
    retryDebts();
  }, [retryAccounts, retryCards, retryDebts]);
  useEffect(() => subscribeFinancialChanges(refreshFinancialData), [refreshFinancialData]);
  const profileId = onboarding?.session?.user?.uuid;
  useEffect(() => {
    if (Platform.OS !== 'ios' || !profileId) return;
    const native = voiceEntryNative();
    if (!native?.takeApplePayFinancialChange) return;
    let mounted = true;
    const check = state => {
      if (state !== 'active') return;
      native.takeApplePayFinancialChange(profileId).then(changed => {
        if (mounted && changed) refreshFinancialData();
      }).catch(() => {});
    };
    const subscription = AppState.addEventListener('change', check);
    check(AppState.currentState);
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, [profileId, refreshFinancialData]);
  const requestedReview = route?.params?.applePayReview;
  const reviewBlocked = itemEdit || voiceVisible || assistantVisible || profilesVisible || (profileVisible && profileForm);
  const accessToken = onboarding?.session?.accessToken;
  useEffect(() => {
    if (!requestedReview || requestedReview.profileId !== profileId || !accessToken || reviewBlocked) return;
    const controller = new AbortController();
    const { loadApplePayReview } = require('../services/applePay');
    loadApplePayReview(requestedReview.uuid, accessToken, controller.signal).then(review => {
      if (controller.signal.aborted || !review) return;
      runSceneUpdate(() => {
        setProfileVisible(false);
        setItemDetails({ uuid: review.uuid, purchase: review.credit === true, reviewRequest: Date.now() });
      });
    }).catch(failure => {
      if (!controller.signal.aborted) showToast({ message: failure.message, type: 'error' });
    }).finally(() => {
      if (!controller.signal.aborted) navigation.setParams({ applePayReview: undefined });
    });
    return () => controller.abort();
  }, [requestedReview, profileId, accessToken, reviewBlocked, navigation, showToast]);
  function closeDeletedDetails() {
    setItemDetails(null);
    refreshFinancialData();
  }
  const openInvoice = useCallback((card, invoice) => {
    runSceneUpdate(() => {
      setItemDetails(null);
      setAccountUuid(null);
      setSelected('AccountManagement');
      setCardUuid(card);
      setInvoiceToOpen(invoice);
    });
  }, []);
  const openAccount = useCallback(uuid => {
    runSceneUpdate(() => {
      setItemDetails(null);
      setCardUuid(null);
      setInvoiceToOpen(null);
      setAccountForm(null);
      setAccountUuid(uuid);
      setSelected('AccountManagement');
    });
  }, []);
  const saveCategory = useCallback(async values => {
    const saved = await persistCategory(values, categoryForm.category);
    if (saved) {
      setCategoryForm(null);
    }
  }, [persistCategory, categoryForm]);
  const deleteCategory = useCallback(async category => {
    if (!(await removeCategory(category))) {
      throw new Error('Aguarde a alteração em andamento.');
    }
    setCategoryForm(null);
    setDashboardRevision(value => value + 1);
    setStatementRevision(value => value + 1);
    setCardRevision(value => value + 1);
    setAccountRevision(value => value + 1);
    showToast({
      type: 'success',
      message: 'Categoria excluída. Seus lançamentos foram preservados.',
    });
  }, [removeCategory, showToast]);
  async function confirmTranscription(transcription) {
    await createTransaction(transcription, onboarding?.session?.accessToken);
    setDashboardRevision(value => value + 1);
    setStatementRevision(value => value + 1);
    showToast({
      type: 'success',
      title: 'Transação registrada!',
      message: 'Seu lançamento foi salvo com sucesso.',
    });
    if (
      selected === 'AccountManagement' ||
      (isAndroid && visitedTabs.AccountManagement)
    ) {
      accountList.retry();
      cardList.retry();
    }
    if (cardUuid) {
      setCardRevision(value => value + 1);
    }
    if (accountUuid) {
      setAccountRevision(value => value + 1);
    }
  }
  const viewCards = useCallback(() => runSceneUpdate(() => setSelected('AccountManagement')), []);
  const viewStatement = useCallback(() => runSceneUpdate(() => setSelected('Statement')), []);
  const createAccount = useCallback(() => runSceneUpdate(() => setAccountForm({ kind: 'account', account: null })), []);
  const createDebt = useCallback(() => runSceneUpdate(() => setAccountForm({ kind: 'debt' })), []);
  const editDebt = useCallback(debt => runSceneUpdate(() => setAccountForm({ kind: 'debt', debt })), []);
  const toggleDebt = useCallback(uuid => setExpandedDebt(previous => previous === uuid ? null : uuid), []);
  const createCard = useCallback(() => runSceneUpdate(() => setAccountForm({ kind: 'card' })), []);
  const editAccount = useCallback(account => runSceneUpdate(() => setAccountUuid(account.uuid)), []);
  const createCategory = useCallback(() => runSceneUpdate(() => setCategoryForm({ category: null })), []);
  const editCategory = useCallback(category => runSceneUpdate(() => setCategoryForm({ category })), []);
  const changeTab = useCallback((key, showDebts = false) => runSceneUpdate(() => {
    setItemDetails(null);
    setInvoiceToOpen(null);
    setCategoryForm(null);
    setAccountForm(null);
    setCardUuid(null);
    setAccountUuid(null);
    setRevealDebts(showDebts);
    setSelected(key);
  }), []);
  const viewDebts = useCallback(() => changeTab('AccountManagement', true), [changeTab]);
  const debtsRevealed = useCallback(() => setRevealDebts(false), []);
  function renderAccountManagementSubscreen() {
    if (initialBalanceUuid) {
      return (
        <CreditCardInitialInvoicesScreen
          key={initialBalanceUuid}
          uuid={initialBalanceUuid}
          accessToken={onboarding?.session?.accessToken}
          onBack={() => setInitialBalanceUuid(null)}
          onSaved={() => {
            setInitialBalanceUuid(null);
            setCardRevision(value => value + 1);
            setDashboardRevision(value => value + 1);
            cardList.retry();
          }}
        />
      );
    }
    if (accountForm) {
      const close = () => setAccountForm(null);
      if (accountForm.kind === 'debt') {
        return (
          <DebtFormScreen
            key={accountForm.debt?.uuid || 'new-debt'}
            debt={accountForm.debt}
            accessToken={onboarding?.session?.accessToken}
            onBack={close}
            onSaved={close}
            onSavingChange={isSaving => { debtSaving.current = isSaving; }}
          />
        );
      }
      if (accountForm.kind === 'card') {
        return (
          <CreateCreditCardScreen
            key={accountForm.card?.uuid || 'new-card'}
            card={accountForm.card}
            onCancel={close}
            onCreated={() => {
              close();
              setCardRevision(value => value + 1);
              setDashboardRevision(value => value + 1);
            }}
          />
        );
      }
      return (
        <CreateAccountScreen
          key={accountForm.account?.uuid || 'new-account'}
          route={{
            params: { fromManagement: true, account: accountForm.account },
          }}
          navigation={{
            goBack: close,
            reset: () => {
              close();
              setAccountRevision(value => value + 1);
            },
          }}
        />
      );
    }
    if (cardUuid) {
      return (
        <CreditCardDetailsScreen
          key={cardUuid}
          uuid={cardUuid}
          accessToken={onboarding?.session?.accessToken}
          onBack={() => {
            setCardUuid(null);
            setInvoiceToOpen(null);
          }}
          onDistribute={() => setInitialBalanceUuid(cardUuid)}
          onEdit={card => setAccountForm({ kind: 'card', card })}
          revision={cardRevision}
          onPayment={() => {
            accountList.retry();
            cardList.retry();
          }}
          onOpenTransaction={openDetails}
          initialInvoiceUuid={invoiceToOpen}
          onDeleted={refreshFinancialData}
        />
      );
    }
    if (accountUuid) {
      return (
        <AccountDetailsScreen
          key={accountUuid}
          uuid={accountUuid}
          accessToken={onboarding?.session?.accessToken}
          onBack={() => setAccountUuid(null)}
          onEdit={account => setAccountForm({ kind: 'account', account })}
          revision={accountRevision}
          onOpenTransaction={openDetails}
          onDeleted={refreshFinancialData}
        />
      );
    }
    return null;
  }
  function renderContent() {
    if (isAndroid) {
      const accountSubscreen =
        selected === 'AccountManagement'
          ? renderAccountManagementSubscreen()
          : null;
      const showHome = !!(visitedTabs.Home || selected === 'Home');
      const showStatement = !!(
        visitedTabs.Statement || selected === 'Statement'
      );
      const showAccounts = !!(
        visitedTabs.AccountManagement || selected === 'AccountManagement'
      );
      const showCategories = !!(
        visitedTabs.Categories || selected === 'Categories'
      );
      return (
        <>
          {showHome && (
            <View
              accessibilityElementsHidden={selected !== 'Home'}
              importantForAccessibility={
                selected !== 'Home' ? 'no-hide-descendants' : 'auto'
              }
              style={[styles.tabPane, selected !== 'Home' && styles.hidden]}
            >
              <HomeScreen
                profile={onboarding?.profile}
                accessToken={onboarding?.session?.accessToken}
                revision={dashboardRevision}
                debtList={debtList}
                onOpenDebts={viewDebts}
                onOpenAccount={openAccount}
                onOpenCard={openInvoice}
                onViewCards={viewCards}
                onOpenTransaction={openDetails}
                onViewStatement={viewStatement}
              />
            </View>
          )}
          {showStatement && (
            <View
              accessibilityElementsHidden={selected !== 'Statement'}
              importantForAccessibility={
                selected !== 'Statement' ? 'no-hide-descendants' : 'auto'
              }
              style={[
                styles.tabPane,
                selected !== 'Statement' && styles.hidden,
              ]}
            >
              <StatementScreen
                accessToken={onboarding?.session?.accessToken}
                onOpenTransaction={openDetails}
                revision={statementRevision}
                onDeleted={refreshFinancialData}
              />
            </View>
          )}
          {showAccounts && (
            <View
              accessibilityElementsHidden={selected !== 'AccountManagement'}
              importantForAccessibility={
                selected !== 'AccountManagement'
                  ? 'no-hide-descendants'
                  : 'auto'
              }
              style={[
                styles.tabPane,
                selected !== 'AccountManagement' && styles.hidden,
              ]}
            >
              <View
                accessibilityElementsHidden={!!accountSubscreen}
                importantForAccessibility={accountSubscreen ? 'no-hide-descendants' : 'auto'}
                style={[styles.tabPane, !!accountSubscreen && styles.hidden]}
              >
                <AccountsScreen
                  {...accountList}
                  profile={onboarding?.profile}
                  cards={cardList.cards}
                  cardsLoading={cardList.loading}
                  cardsError={cardList.error}
                  onRetryCards={cardList.retry}
                  onOpenCard={openInvoice}
                  onRetry={accountList.retry}
                  onCreate={createAccount}
                  onCreateCard={createCard}
                  debtList={debtList}
                  revealDebts={revealDebts && selected === 'AccountManagement' && !accountSubscreen}
                  onDebtsRevealed={debtsRevealed}
                  onCreateDebt={createDebt}
                  onEditDebt={editDebt}
                  expandedDebt={expandedDebt}
                  onToggleDebt={toggleDebt}
                  onEdit={editAccount}
                />
              </View>
              {accountSubscreen}
            </View>
          )}
          {showCategories && (
            <View
              accessibilityElementsHidden={selected !== 'Categories'}
              importantForAccessibility={
                selected !== 'Categories' ? 'no-hide-descendants' : 'auto'
              }
              style={[
                styles.tabPane,
                selected !== 'Categories' && styles.hidden,
              ]}
            >
              {categoryForm ? (
                <CategoryFormScreen
                  key={
                    categoryForm.category?.uuid ??
                    categoryForm.category?.name ??
                    'new-category'
                  }
                  category={categoryForm.category}
                  existingCategories={[...defaultCategories, ...categories]}
                  saving={saving}
                  onSave={saveCategory}
                  onDelete={deleteCategory}
                  onCancel={() => setCategoryForm(null)}
                />
              ) : (
                <CategoriesScreen
                  categories={categories}
                  defaultCategories={defaultCategories}
                  accessToken={onboarding?.session?.accessToken}
                  revision={dashboardRevision + statementRevision}
                  loading={loading}
                  error={error}
                  onRetry={retry}
                  onCreate={createCategory}
                  onEdit={editCategory}
                  onDelete={deleteCategory}
                />
              )}
            </View>
          )}
        </>
      );
    }
    if (selected === 'Home') {
      return (
        <HomeScreen
          profile={onboarding?.profile}
          accessToken={onboarding?.session?.accessToken}
          revision={dashboardRevision}
          debtList={debtList}
          onOpenDebts={viewDebts}
          onOpenAccount={openAccount}
          onOpenCard={openInvoice}
          onViewCards={viewCards}
          onOpenTransaction={openDetails}
          onViewStatement={viewStatement}
        />
      );
    }
    if (selected === 'Statement') {
      return (
        <StatementScreen
          accessToken={onboarding?.session?.accessToken}
          onOpenTransaction={openDetails}
          revision={statementRevision}
          onDeleted={refreshFinancialData}
        />
      );
    }
    if (selected === 'AccountManagement') {
      const subscreen = renderAccountManagementSubscreen();
      const debtFormOpen = accountForm?.kind === 'debt';
      if (subscreen && !debtFormOpen) {
        return subscreen;
      }
      return (
        <>
          <View accessibilityElementsHidden={debtFormOpen} style={[styles.tabPane, debtFormOpen && styles.hidden]}>
            <AccountsScreen
              {...accountList}
              profile={onboarding?.profile}
              cards={cardList.cards}
              cardsLoading={cardList.loading}
              cardsError={cardList.error}
              onRetryCards={cardList.retry}
              onOpenCard={openInvoice}
              onRetry={accountList.retry}
              onCreate={createAccount}
              onCreateCard={createCard}
              debtList={debtList}
              revealDebts={revealDebts && !debtFormOpen}
              onDebtsRevealed={debtsRevealed}
              onCreateDebt={createDebt}
              onEditDebt={editDebt}
              expandedDebt={expandedDebt}
              onToggleDebt={toggleDebt}
              onEdit={editAccount}
            />
          </View>
          {subscreen}
        </>
      );
    }
    if (categoryForm) {
      return (
        <CategoryFormScreen
          key={
            categoryForm.category?.uuid ??
            categoryForm.category?.name ??
            'new-category'
          }
          category={categoryForm.category}
          existingCategories={[...defaultCategories, ...categories]}
          saving={saving}
          onSave={saveCategory}
          onDelete={deleteCategory}
          onCancel={() => setCategoryForm(null)}
        />
      );
    }
    return (
      <CategoriesScreen
        categories={categories}
        defaultCategories={defaultCategories}
        accessToken={onboarding?.session?.accessToken}
        revision={dashboardRevision + statementRevision}
        loading={loading}
        error={error}
        onRetry={retry}
        onCreate={createCategory}
        onEdit={editCategory}
        onDelete={deleteCategory}
      />
    );
  }
  function renderProfile() {
    const backToProfile = () => setProfileForm(null);
    if (profileForm === 'edit') {
      return (
        <EditProfileScreen
          profile={onboarding?.profile}
          onSave={onboarding?.updateProfile}
          onBack={backToProfile}
        />
      );
    }
    if (profileForm === 'password') {
      return (
        <ChangePasswordScreen
          onSave={onboarding?.changePassword}
          onBack={backToProfile}
          onForgotPassword={() => setProfileForm('recovery')}
        />
      );
    }
    if (profileForm === 'recovery') {
      return (
        <ForgotPasswordScreen
          initialEmail={onboarding?.profile?.email}
          onBack={() => setProfileForm('password')}
          backLabel="Voltar para alterar senha"
        />
      );
    }
    return (
      <ProfileScreen
        profile={onboarding?.profile}
        session={onboarding?.session}
        onBack={() => setProfileVisible(false)}
        onLogout={onboarding.logout}
        onEdit={() => setProfileForm('edit')}
        onPassword={() => setProfileForm('password')}

      />
    );
  }
  function getScene() {
    const order = [
      'Home',
      'Statement',
      'AccountManagement',
      'Categories',
    ].indexOf(selected);
    const base = { key: selected, depth: 0, order };
    if (selected === 'AccountManagement') {
      if (initialBalanceUuid) {
        base.key += `:initial:${initialBalanceUuid}`;
        base.depth = 3;
      } else if (accountForm) {
        base.key += `:form:${accountForm.kind}:${
          accountForm.card?.uuid || accountForm.account?.uuid || accountForm.debt?.uuid || 'new'
        }`;
        base.depth = cardUuid || accountUuid ? 2 : 1;
      } else if (cardUuid || accountUuid) {
        base.key += `:details:${cardUuid || accountUuid}`;
        base.depth = 1;
      }
    } else if (selected === 'Categories' && categoryForm) {
      base.key += `:form:${
        categoryForm.category?.uuid || categoryForm.category?.name || 'new'
      }`;
      base.depth = 1;
    }
    if (profileVisible) {
      return {
        key: `profile:${profileForm || 'overview'}`,
        depth: profileForm === 'recovery' ? 3 : profileForm ? 2 : 1,
        order,
      };
    }
    if (itemEdit) {
      return {
        key: `edit:${itemEdit.details.uuid}`,
        depth: base.depth + 2,
        order,
      };
    }
    if (itemDetails) {
      return {
        key: `transaction:${itemDetails.purchase}:${itemDetails.uuid}`,
        depth: base.depth + 1,
        order,
      };
    }
    return base;
  }
  const scene = getScene();
  const showDock =
    !itemEdit &&
    !accountForm &&
    !initialBalanceUuid &&
    !profileVisible &&
    !categoryForm;
  return (
    <ThemeVariant>
      <DockProvider
        sceneKey={scene.key}
        bottomInset={insets.bottom}
        headerHeight={showAppHeader ? header.height : 0}
      >
        <AssistantExperience captureScope={`${onboarding?.activeProfileId || "none"}:${scene.key}:${scheme}`} key={onboarding?.activeProfileId || 'no-profile'} visible={assistantVisible} dockOrigin={assistantOrigin} startupTrace={startupTrace} appFrameRef={appFrame} getDockOrigin={measureAssistantDock} onDockCovered={coverAssistantDock} onClose={closeAssistant}
          profileId={onboarding?.activeProfileId} accessToken={onboarding?.session?.accessToken}>
        <View
          style={[
            styles.background,
            { backgroundColor: colors.background },
          ]}
        >
          <StatusBar
            barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'}
          />
          <View style={[styles.canvas, { paddingTop: insets.top }]}>
            {Platform.OS === 'android' && <AmbientLight enabled={!voiceVisible && !assistantVisible} />}
            <DockBackdrop style={styles.backdrop}>
              {/* No Android, a luz do topo não precisa entrar na amostra do dock. */}
              {Platform.OS !== 'android' && <AmbientLight enabled={!voiceVisible && !assistantVisible} />}
              <ScreenTransition
                sceneKey={scene.key}
                depth={scene.depth}
                order={scene.order}
              >
                <View
                  accessibilityElementsHidden={profileVisible}
                  importantForAccessibility={
                    profileVisible ? 'no-hide-descendants' : 'auto'
                  }
                  style={[
                    styles.content,
                    (itemDetails || profileVisible) && styles.hidden,
                  ]}
                >
                  {renderContent()}
                </View>
                {profileVisible && (
                  <View style={styles.profile}>{renderProfile()}</View>
                )}
                {itemEdit ? (
                  <View style={styles.content}>
                    <EditTransactionScreen
                      key={itemEdit.details.uuid}
                      details={itemEdit.details}
                      purchase={itemEdit.purchase}
                      accessToken={onboarding?.session?.accessToken}
                      onSavingChange={setItemSaving}
                      onBack={() => setItemEdit(null)}
                      onSaved={() => {
                        setItemEdit(null);
                        closeDeletedDetails();
                      }}
                    />
                  </View>
                ) : (
                  itemDetails && (
                    <View style={styles.content}>
                      {itemDetails.purchase ? (
                        <CreditCardPurchaseDetailsScreen
                          key={itemDetails.uuid}
                          uuid={itemDetails.uuid}
                          reviewRequest={itemDetails.reviewRequest}
                          selectedInvoiceUuid={itemDetails.invoiceUuid}
                          accessToken={onboarding?.session?.accessToken}
                          onBack={() => setItemDetails(null)}
                          onOpenInvoice={openInvoice}
                          onDeleted={closeDeletedDetails}
                          onEdit={details =>
                            setItemEdit({ details, purchase: true })
                          }
                        />
                      ) : (
                        <TransactionDetailsScreen
                          key={itemDetails.uuid}
                          uuid={itemDetails.uuid}
                          reviewRequest={itemDetails.reviewRequest}
                          accessToken={onboarding?.session?.accessToken}
                          onBack={() => setItemDetails(null)}
                          onDeleted={closeDeletedDetails}
                          onEdit={details =>
                            setItemEdit({ details, purchase: false })
                          }
                        />
                      )}
                    </View>
                  )
                )}
              </ScreenTransition>
            </DockBackdrop>
            <FloatingAppHeader
              visible={showAppHeader && !voiceVisible}
              topInset={insets.top}
              profile={onboarding?.profile}
              onOpenProfile={() => setProfilesVisible(true)}
            />
            {showDock && !voiceVisible && (
              <BottomNavigator
                selected={selected}
                onSelect={changeTab}
                onAssistant={openAssistant}
                assistantOpen={assistantCovered}
                onMicrophone={() => setVoiceVisible(true)}
                microphoneOpen={voiceVisible}
              />
            )}
          </View>
          <VoiceDrawer
            visible={voiceVisible}
            onClose={() => setVoiceVisible(false)}
            onConfirm={confirmTranscription}
          />
          <ProfileSwitcherDrawer
            visible={profilesVisible}
            profiles={onboarding.profiles}
            activeProfileId={onboarding.activeProfileId}
            onClose={() => setProfilesVisible(false)}
            onSelect={onboarding.switchProfile}
            onLogout={onboarding.logout}
            onAdd={() => navigation.navigate('Login', { addingAccount: true })}
            onRequireLogin={profile =>
              navigation.navigate('Login', {
                addingAccount: true,
                email: profile.email,
              })
            }
            onOpenProfile={() => {
              setProfileForm(null);
              setProfileVisible(true);
            }}
          />
        </View>
        </AssistantExperience>
      </DockProvider>
    </ThemeVariant>
  );
}
const createStyles = colors =>
  StyleSheet.create({
    background: { flex: 1, backgroundColor: colors.background },
    canvas: { flex: 1, width: '100%', maxWidth: 460, alignSelf: 'center' },
    backdrop: { flex: 1 },
    content: { flex: 1, paddingBottom: 18 },
    tabPane: { flex: 1 },
    profile: { flex: 1 },
    hidden: { display: 'none' },
  });
