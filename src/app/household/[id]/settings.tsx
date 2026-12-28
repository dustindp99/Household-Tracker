import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Share, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/auth/AuthProvider';
import {
  createInvite,
  deleteHousehold,
  errorMessage,
  getHousehold,
  inviteLink,
  inviteMessage,
  type InviteRole,
  leaveHousehold,
  listMembers,
  listPendingInvites,
  removeMember,
  renameHousehold,
  revokeInvite,
  setMemberRole,
  transferOwnership,
  updateDisplayName,
} from '@/lib/households';
import { Button, Field, Group, MessageScreen, Row, Screen, SectionHeader } from '@/ui/components';
import { colors, type } from '@/ui/theme';

function confirm(title: string, message: string, action: string, onConfirm: () => void) {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: action, style: 'destructive', onPress: onConfirm },
  ]);
}

function NameEditor(props: {
  label: string;
  value: string;
  maxLength: number;
  onSave: (name: string) => void;
}) {
  const [name, setName] = useState(props.value);
  const isChanged = name.trim() !== props.value;

  return (
    <View style={styles.nameEditor}>
      <Field
        label={props.label}
        value={name}
        onChangeText={setName}
        autoCapitalize="words"
        maxLength={props.maxLength}
      />
      {isChanged && !!name.trim() && (
        <Button size="small" title="Save" onPress={() => props.onSave(name)} style={styles.save} />
      )}
    </View>
  );
}

export default function HouseholdScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const queryClient = useQueryClient();

  const household = useQuery({ queryKey: ['households', id], queryFn: () => getHousehold(id) });
  const members = useQuery({ queryKey: ['households', id, 'members'], queryFn: () => listMembers(id) });
  const me = members.data?.find((member) => member.user_id === session?.user.id);
  const isOwner = me?.role === 'owner';
  const invites = useQuery({
    queryKey: ['households', id, 'invites'],
    queryFn: () => listPendingInvites(id),
    enabled: isOwner,
  });

  useFocusEffect(
    useCallback(() => {
      queryClient.invalidateQueries({ queryKey: ['households', id] });
    }, [queryClient, id]),
  );

  async function run(action: () => Promise<unknown>) {
    try {
      await action();
    } catch (error) {
      Alert.alert("That didn't work", errorMessage(error));
    }
    await queryClient.invalidateQueries({ queryKey: ['households'] });
  }

  function goHomeAfter(action: () => Promise<unknown>) {
    return run(async () => {
      await action();
      router.replace('/');
    });
  }

  async function shareInvite(code: string) {
    await Share.share({ message: inviteMessage(household.data?.name ?? '', code, inviteLink(code)) });
  }

  function invite(role: InviteRole) {
    return run(async () => {
      const created = await createInvite(id, role);
      await shareInvite(created.code);
    });
  }

  if (household.isPending || members.isPending) {
    return <MessageScreen />;
  }

  if (household.isError || members.isError) {
    return (
      <MessageScreen>
        <Text style={type.body}>{errorMessage(household.error ?? members.error)}</Text>
      </MessageScreen>
    );
  }

  if (!household.data || !me) {
    return (
      <MessageScreen>
        <Text style={type.body}>You no longer have access to this household.</Text>
      </MessageScreen>
    );
  }

  const householdName = household.data.name;

  return (
    <Screen keyboardShouldPersistTaps="handled">
      {isOwner && (
        <NameEditor
          key={`household-${householdName}`}
          label="Household name"
          value={householdName}
          maxLength={80}
          onSave={(name) => run(() => renameHousehold(id, name))}
        />
      )}
      <NameEditor
        key={`me-${me.display_name}`}
        label="Your name in this household"
        value={me.display_name}
        maxLength={50}
        onSave={(name) => run(() => updateDisplayName(id, name))}
      />

      <View style={styles.section}>
        <SectionHeader title="Members" />
        <Group>
          {members.data.map((member) => (
            <Row key={member.id} style={styles.stacked}>
              <View style={styles.line}>
                <Text style={[type.body, styles.grow]}>
                  {member.display_name}
                  {member.id === me.id ? ' (you)' : ''}
                </Text>
                <Text style={[type.small, styles.role]}>{member.role}</Text>
              </View>
              {isOwner && member.role !== 'owner' && (
                <View style={styles.actions}>
                  <Button
                    size="small"
                    variant="secondary"
                    title={member.role === 'editor' ? 'Make viewer' : 'Make editor'}
                    onPress={() =>
                      run(() => setMemberRole(member.id, member.role === 'editor' ? 'viewer' : 'editor'))
                    }
                  />
                  <Button
                    size="small"
                    variant="secondary"
                    title="Make owner"
                    onPress={() =>
                      confirm(
                        `Make ${member.display_name} the owner?`,
                        'You will become an editor, and only they will be able to manage this household.',
                        'Transfer',
                        () => run(() => transferOwnership(member.id)),
                      )
                    }
                  />
                  <Button
                    size="small"
                    variant="danger"
                    title="Remove"
                    onPress={() =>
                      confirm(
                        `Remove ${member.display_name}?`,
                        'They will lose access to this household right away.',
                        'Remove',
                        () => run(() => removeMember(member.id)),
                      )
                    }
                  />
                </View>
              )}
            </Row>
          ))}
        </Group>
      </View>

      {isOwner && (
        <View style={styles.section}>
          <SectionHeader title="Invites" />
          <Text style={type.hint}>Each invite works once and expires after 7 days.</Text>
          <View style={styles.actions}>
            <Button
              size="small"
              variant="outline"
              icon="user-plus"
              title="Invite an editor"
              onPress={() => invite('editor')}
            />
            <Button
              size="small"
              variant="outline"
              icon="eye"
              title="Invite a viewer"
              onPress={() => invite('viewer')}
            />
          </View>
          {!!invites.data?.length && (
            <Group>
              {invites.data.map((pending) => (
                <Row key={pending.id}>
                  <View style={styles.grow}>
                    <Text style={[type.strong, styles.code]}>{pending.code}</Text>
                    <Text style={[type.small, styles.role]}>{pending.role}</Text>
                  </View>
                  <Button
                    size="small"
                    variant="secondary"
                    icon="share"
                    title="Share"
                    onPress={() => run(() => shareInvite(pending.code))}
                  />
                  <Button
                    size="small"
                    variant="danger"
                    title="Cancel invite"
                    onPress={() => run(() => revokeInvite(pending.id))}
                  />
                </Row>
              ))}
            </Group>
          )}
        </View>
      )}

      <View style={[styles.section, styles.danger]}>
        {isOwner ? (
          <>
            <Text style={type.hint}>To leave this household, first make another member the owner.</Text>
            <Button
              variant="danger"
              icon="trash-2"
              title="Delete household"
              onPress={() =>
                confirm(
                  `Delete ${householdName}?`,
                  'This permanently deletes the household and its data for every member.',
                  'Delete',
                  () => goHomeAfter(() => deleteHousehold(id)),
                )
              }
            />
          </>
        ) : (
          <Button
            variant="danger"
            icon="log-out"
            title="Leave household"
            onPress={() =>
              confirm(
                `Leave ${householdName}?`,
                'You will need a new invite to rejoin.',
                'Leave',
                () => goHomeAfter(() => leaveHousehold(id)),
              )
            }
          />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  nameEditor: {
    gap: 8,
  },
  save: {
    alignSelf: 'flex-start',
  },
  section: {
    gap: 16,
  },
  stacked: {
    alignItems: 'stretch',
    flexDirection: 'column',
    gap: 10,
    paddingVertical: 14,
  },
  line: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
  },
  grow: {
    flex: 1,
  },
  role: {
    textTransform: 'capitalize',
  },
  code: {
    letterSpacing: 1.5,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  danger: {
    borderColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 8,
    paddingTop: 24,
  },
});
