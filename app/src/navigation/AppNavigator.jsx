import { useTheme } from '../contexts/ThemeContext';
import React, { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { DefaultTheme, DarkTheme, NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import LoginScreen from '../screens/LoginScreen';
import RegisterScreen from '../screens/RegisterScreen';
import ForgotPasswordScreen from '../screens/ForgotPasswordScreen';
import CreateAccountScreen from '../screens/CreateAccountScreen';
import AddFinancialItemScreen from '../screens/AddFinancialItemScreen';
import CreateCreditCardScreen from '../screens/CreateCreditCardScreen';
import AccountsSummaryScreen from '../screens/AccountsSummaryScreen';

import { useIsFocused } from '@react-navigation/native';
import { useOnboarding } from '../contexts/OnboardingContext';
import MainTabs from './MainTabs';
import ProtectedScreen from './ProtectedScreen';
import SessionRetry from '../components/SessionRetry';
import { AppSkeleton } from '../components/Skeleton';
import useReducedMotion from '../hooks/useReducedMotion';
import { voiceEntryNative } from '../services/voiceEntryNative';

const Stack = createNativeStackNavigator();

function ProtectedHome(props) { return <ProtectedScreen component={MainTabs} active={useIsFocused()} {...props} />; }
function ProtectedCreateAccount(props) { return <ProtectedScreen component={CreateAccountScreen} active={useIsFocused()} {...props} />; }
function ProtectedAddFinancialItem(props) { return <ProtectedScreen component={AddFinancialItemScreen} active={useIsFocused()} {...props} />; }
function ProtectedCreateCreditCard(props) { return <ProtectedScreen component={CreateCreditCardScreen} active={useIsFocused()} {...props} />; }
function ProtectedAccounts(props) { return <ProtectedScreen component={AccountsSummaryScreen} active={useIsFocused()} {...props} />; }

export default function AppNavigator({ initialRouteName = 'Home' }) {
  const { colors, scheme } = useTheme();
  const baseTheme = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const theme = { ...baseTheme, colors: { ...baseTheme.colors, background: colors.background, primary: colors.primary, text: colors.text, card: colors.surface, border: colors.border } };
  const { ready, restoreError, retryRestore, sessionEpoch, session, sessionStartRoute } = useOnboarding();
  const reducedMotion = useReducedMotion();
  const navigation = useNavigationContainerRef();
  const [navigationReady, setNavigationReady] = useState(false);
  const profileId = session?.user?.uuid;
  const hasSession = !!session?.accessToken;
  useEffect(() => {
    if (Platform.OS !== 'ios' || !navigationReady || !profileId || !hasSession) return;
    const native = voiceEntryNative();
    if (!native?.takeApplePayReview) return;
    let active = true;
    const check = (state = AppState.currentState) => {
      if (state !== 'active' || !navigation.isReady()) return;
      native.takeApplePayReview(profileId).then(uuid => {
        if (active && uuid && navigation.isReady()) {
          navigation.navigate('Home', { applePayReview: { uuid, profileId } });
        }
      }).catch(() => {});
    };
    const foreground = AppState.addEventListener('change', check);
    const notification = native.addListener('onApplePayReview', () => check());
    check();
    return () => {
      active = false;
      notification.remove();
      foreground.remove();
    };
  }, [navigation, navigationReady, profileId, hasSession, sessionEpoch]);
  if (!ready) { return <AppSkeleton />; }
  if (restoreError) { return <SessionRetry message={restoreError} onRetry={retryRestore} />; }
  return <NavigationContainer key={sessionEpoch} ref={navigation} onReady={() => setNavigationReady(true)} theme={theme}>
    <Stack.Navigator initialRouteName={session ? sessionStartRoute : initialRouteName} screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background }, animation: reducedMotion ? 'none' : 'slide_from_right', animationDuration: 360 }}>
      <Stack.Screen name="Home" component={ProtectedHome} />
      <Stack.Screen name="Login" component={LoginScreen} />
      <Stack.Screen name="Register" component={RegisterScreen} />
      <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
      <Stack.Screen name="CreateAccount" component={ProtectedCreateAccount} />
      <Stack.Screen name="AddFinancialItem" component={ProtectedAddFinancialItem} />
      <Stack.Screen name="CreateCreditCard" component={ProtectedCreateCreditCard} />
      <Stack.Screen name="Accounts" component={ProtectedAccounts} />
    </Stack.Navigator>
  </NavigationContainer>;
}
