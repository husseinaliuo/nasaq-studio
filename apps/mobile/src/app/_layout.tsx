import { Almarai_400Regular, Almarai_700Bold } from '@expo-google-fonts/almarai';
import { Changa_600SemiBold, Changa_700Bold, Changa_800ExtraBold } from '@expo-google-fonts/changa';
import { JetBrainsMono_500Medium } from '@expo-google-fonts/jetbrains-mono';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { I18nManager } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PushListener } from '@/push';
import { SessionProvider, useSession } from '@/session';
import { colors, fonts } from '@/theme';

// Store builds are right to left from the native side (app.config.ts). This covers Expo Go.
if (!I18nManager.isRTL) {
  I18nManager.allowRTL(true);
  I18nManager.forceRTL(true);
}

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Almarai_400Regular,
    Almarai_700Bold,
    Changa_600SemiBold,
    Changa_700Bold,
    Changa_800ExtraBold,
    JetBrainsMono_500Medium,
  });
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <StatusBar style="light" />
        {/* If a font fails to load, the system Arabic font still reads well: go on without it. */}
        <Navigator ready={fontsLoaded || !!fontError} />
      </SessionProvider>
    </SafeAreaProvider>
  );
}

function Navigator({ ready }: { ready: boolean }) {
  const { state } = useSession();
  const loading = !ready || state.status === 'loading';

  useEffect(() => {
    if (!loading) void SplashScreen.hideAsync();
  }, [loading]);

  if (loading) return null;
  const signedIn = state.status === 'signedIn';
  return (
    <>
      {signedIn && <PushListener />}
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: colors.surface },
          headerStyle: { backgroundColor: colors.surface },
          headerShadowVisible: false,
          headerTintColor: colors.accent,
          headerTitleStyle: { fontFamily: fonts.displayBold, fontSize: 20, color: colors.ink },
          headerBackButtonDisplayMode: 'minimal',
        }}
      >
        <Stack.Protected guard={signedIn} redirectTo="sign-in">
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="new" />
          <Stack.Screen name="consent" />
          <Stack.Screen name="project/[id]" />
          <Stack.Screen name="generation/[id]" />
          <Stack.Screen name="report/[id]" />
          <Stack.Screen name="characters/index" />
          <Stack.Screen name="characters/[id]" />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn} redirectTo="/">
          <Stack.Screen name="sign-in" options={{ headerShown: false }} />
          <Stack.Screen name="verify" />
        </Stack.Protected>
        <Stack.Screen name="help" />
      </Stack>
    </>
  );
}
