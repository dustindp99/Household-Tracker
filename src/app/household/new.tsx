import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';

import { createHousehold, errorMessage } from '@/lib/households';
import { Button, ErrorText, Field, Screen } from '@/ui/components';

export default function NewHouseholdScreen() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function create() {
    setIsBusy(true);
    setError(null);
    try {
      const householdId = await createHousehold(name, displayName);
      await queryClient.invalidateQueries({ queryKey: ['households'] });
      router.replace(`/household/${householdId}`);
    } catch (createError) {
      setError(errorMessage(createError));
      setIsBusy(false);
    }
  }

  return (
    <Screen keyboardShouldPersistTaps="handled">
      <Field
        label="Household name"
        value={name}
        onChangeText={setName}
        placeholder="Home"
        autoCapitalize="words"
        maxLength={80}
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
        title="Create household"
        onPress={create}
        disabled={isBusy || !name.trim() || !displayName.trim()}
      />
      {error && <ErrorText>{error}</ErrorText>}
    </Screen>
  );
}
