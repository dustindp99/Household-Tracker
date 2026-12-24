import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';

import { errorMessage, joinHousehold } from '@/lib/households';
import { isValidInviteCode, normalizeInviteCode } from '@/lib/validation';
import { Button, ErrorText, Field, Screen } from '@/ui/components';

export function JoinForm({ initialCode = '' }: { initialCode?: string }) {
  const queryClient = useQueryClient();
  const [code, setCode] = useState(normalizeInviteCode(initialCode));
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function join() {
    setIsBusy(true);
    setError(null);
    try {
      const householdId = await joinHousehold(code, displayName);
      await queryClient.invalidateQueries({ queryKey: ['households'] });
      router.replace(`/household/${householdId}`);
    } catch (joinError) {
      setError(errorMessage(joinError));
      setIsBusy(false);
    }
  }

  return (
    <Screen keyboardShouldPersistTaps="handled">
      <Field
        label="Invite code"
        value={code}
        onChangeText={(text) => setCode(normalizeInviteCode(text))}
        placeholder="K7M2QXAB"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={8}
      />
      <Field
        label="Your name in this household"
        value={displayName}
        onChangeText={setDisplayName}
        placeholder="Sam"
        accessibilityLabel="Your name"
        autoCapitalize="words"
        maxLength={50}
      />
      <Button
        title="Join household"
        onPress={join}
        disabled={isBusy || !isValidInviteCode(code) || !displayName.trim()}
      />
      {error && <ErrorText>{error}</ErrorText>}
    </Screen>
  );
}
