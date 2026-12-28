import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';

import { supabase } from '@/lib/supabase';
import { CODE_LENGTH, isValidCode, isValidEmail, normalizeEmail } from '@/lib/validation';
import { Button, ErrorText, HouseMark, Input } from '@/ui/components';
import { colors, type } from '@/ui/theme';

export default function SignInScreen() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function sendCode(address: string) {
    setIsBusy(true);
    setError(null);
    const { error: sendError } = await supabase.auth.signInWithOtp({ email: address });
    setIsBusy(false);
    if (sendError) {
      setError(`Couldn't send the code. ${sendError.message}`);
      return;
    }
    setSentTo(address);
  }

  async function verifyCode(address: string) {
    setIsBusy(true);
    setError(null);
    const { error: verifyError } = await supabase.auth.verifyOtp({
      email: address,
      token: code,
      type: 'email',
    });
    // On success the auth listener swaps this screen for the signed-in stack.
    setIsBusy(false);
    if (verifyError) {
      setError("That code didn't work. Check it or request a new one.");
    }
  }

  function useDifferentEmail() {
    setSentTo(null);
    setCode('');
    setError(null);
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.brand}>
        <HouseMark size={56} />
        <Text style={type.title}>Household Tracker</Text>
      </View>

      {sentTo === null ? (
        <>
          <Text style={[type.body, styles.muted]}>Enter your email and we'll send you a sign-in code.</Text>
          <Input
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            accessibilityLabel="Email address"
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="emailAddress"
          />
          <Button
            title="Send code"
            onPress={() => sendCode(normalizeEmail(email))}
            disabled={isBusy || !isValidEmail(email)}
          />
        </>
      ) : (
        <>
          <Text style={[type.body, styles.muted]}>
            Enter the {CODE_LENGTH}-digit code sent to {sentTo}.
          </Text>
          <Input
            value={code}
            onChangeText={setCode}
            placeholder="123456"
            accessibilityLabel="Sign-in code"
            autoComplete="one-time-code"
            keyboardType="number-pad"
            maxLength={CODE_LENGTH}
            textContentType="oneTimeCode"
          />
          <Button
            title="Sign in"
            onPress={() => verifyCode(sentTo)}
            disabled={isBusy || !isValidCode(code)}
          />
          <View style={styles.links}>
            <Button variant="text" title="Resend code" onPress={() => sendCode(sentTo)} disabled={isBusy} />
            <Button variant="text" title="Use a different email" onPress={useDifferentEmail} disabled={isBusy} />
          </View>
        </>
      )}

      {error && <ErrorText>{error}</ErrorText>}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: 'center',
    gap: 14,
    padding: 24,
  },
  brand: {
    gap: 16,
    marginBottom: 8,
  },
  muted: {
    color: colors.muted,
  },
  links: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
});
