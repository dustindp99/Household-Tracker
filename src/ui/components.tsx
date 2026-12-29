import Feather from '@expo/vector-icons/Feather';
import { Children, type ComponentProps, Fragment, isValidElement, type ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  type StyleProp,
  StyleSheet,
  Switch,
  type SwitchProps,
  Text,
  TextInput,
  type TextInputProps,
  View,
  type ViewStyle,
} from 'react-native';

import { colors, fonts, gutter, type } from './theme';

export type IconName = ComponentProps<typeof Feather>['name'];

export function Icon(props: { name: IconName; size?: number; color?: string }) {
  return <Feather name={props.name} size={props.size ?? 20} color={props.color ?? colors.icon} aria-hidden />;
}

// A scrolling screen with the standard padding. Groups inside it stretch to the screen edges.
export function Screen(props: {
  children: ReactNode;
  keyboardShouldPersistTaps?: 'always' | 'never' | 'handled';
  contentStyle?: StyleProp<ViewStyle>;
}) {
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.screenContent, props.contentStyle]}
      keyboardShouldPersistTaps={props.keyboardShouldPersistTaps}
      // iOS doesn't resize the screen for the keyboard as Android does, so scroll fields above it.
      automaticallyAdjustKeyboardInsets
    >
      {props.children}
    </ScrollView>
  );
}

// A plain screen for loading, errors and short messages.
export function MessageScreen(props: { children?: ReactNode }) {
  return <View style={[styles.screen, styles.screenContent]}>{props.children}</View>;
}

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'text' | 'danger';

export function Button(props: {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: 'regular' | 'small';
  icon?: IconName;
  disabled?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const variant = props.variant ?? 'primary';
  const textColor = {
    primary: colors.onAccent,
    secondary: colors.text,
    outline: colors.accent,
    text: colors.accent,
    danger: colors.danger,
  }[variant];
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel}
      accessibilityHint={props.accessibilityHint}
      accessibilityState={{ disabled: !!props.disabled }}
      hitSlop={props.size === 'small' ? 4 : 0}
      style={({ pressed }) => [
        styles.button,
        props.size === 'small' && styles.buttonSmall,
        styles[variant],
        pressed && (variant === 'primary' ? styles.primaryPressed : styles.otherPressed),
        props.disabled && styles.disabled,
        props.style,
      ]}
    >
      {props.icon && <Icon name={props.icon} size={props.size === 'small' ? 16 : 18} color={textColor} />}
      <Text style={[styles.buttonText, props.size === 'small' && styles.buttonTextSmall, { color: textColor }]}>
        {props.title}
      </Text>
      {props.children}
    </Pressable>
  );
}

export function IconButton(props: { icon: IconName; label: string; onPress: () => void; color?: string }) {
  return (
    <Pressable
      onPress={props.onPress}
      accessibilityRole="button"
      accessibilityLabel={props.label}
      style={({ pressed }) => [styles.iconButton, pressed && styles.otherPressed]}
    >
      <Icon name={props.icon} size={22} color={props.color} />
    </Pressable>
  );
}

// A white band of rows with hairline dividers between them, reaching both screen edges.
export function Group(props: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const rows = Children.toArray(props.children);
  return (
    <View style={[styles.group, props.style]}>
      {rows.map((row, index) => (
        // Children.toArray keeps each row's own key, so rows stay matched to their items.
        <Fragment key={isValidElement(row) && row.key != null ? row.key : index}>
          {index > 0 && <View style={styles.divider} />}
          {row}
        </Fragment>
      ))}
    </View>
  );
}

export function Row(props: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.row, props.style]}>{props.children}</View>;
}

export function SectionHeader(props: {
  title: string;
  action?: { title: string; onPress: () => void; accessibilityLabel?: string };
}) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={type.section} accessibilityRole="header">
        {props.title}
      </Text>
      {props.action && (
        <Pressable
          onPress={props.action.onPress}
          accessibilityRole="button"
          accessibilityLabel={props.action.accessibilityLabel}
          hitSlop={8}
          style={styles.sectionAction}
        >
          <Text style={styles.sectionActionText}>{props.action.title}</Text>
        </Pressable>
      )}
    </View>
  );
}

export function Input(props: TextInputProps & { invalid?: boolean }) {
  const { invalid, style, ...rest } = props;
  return (
    <TextInput
      placeholderTextColor={colors.faint}
      {...rest}
      style={[styles.input, props.multiline && styles.multiline, invalid && styles.invalid, style]}
    />
  );
}

// A labelled text field. Screen readers hear the label as the field's name.
export function Field(props: TextInputProps & { label: string; hint?: string; invalid?: boolean }) {
  const { label, hint, ...rest } = props;
  return (
    <View style={styles.field}>
      <Text style={type.label}>{label}</Text>
      <Input accessibilityLabel={label} {...rest} />
      {hint && <Text style={type.hint}>{hint}</Text>}
    </View>
  );
}

export function Toggle(props: SwitchProps) {
  return (
    <Switch
      trackColor={{ false: colors.switchOff, true: colors.accent }}
      thumbColor={colors.surface}
      ios_backgroundColor={colors.switchOff}
      {...props}
    />
  );
}

export function Banner(props: { children: ReactNode; icon?: IconName }) {
  return (
    <View style={styles.banner} accessibilityRole="alert">
      <Icon name={props.icon ?? 'wifi-off'} size={18} color={colors.noticeText} />
      <Text style={styles.bannerText}>{props.children}</Text>
    </View>
  );
}

export function ErrorText(props: { children: ReactNode }) {
  return (
    <Text style={type.error} accessibilityRole="alert">
      {props.children}
    </Text>
  );
}

// The small wood-toned house mark used beside household names.
export function HouseMark(props: { size?: number }) {
  const size = props.size ?? 44;
  return (
    <View style={[styles.houseMark, { width: size, height: size, borderRadius: size * 0.27 }]}>
      <Icon name="home" size={size * 0.5} color={colors.surface} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  screenContent: {
    flexGrow: 1,
    gap: 16,
    paddingHorizontal: gutter,
    paddingTop: 16,
    paddingBottom: 40,
  },
  button: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    minHeight: 50,
    paddingHorizontal: 18,
  },
  buttonSmall: {
    borderRadius: 10,
    minHeight: 40,
    paddingHorizontal: 14,
  },
  primary: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  secondary: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
  },
  outline: {
    backgroundColor: colors.surface,
    borderColor: colors.accent,
  },
  text: {
    backgroundColor: 'transparent',
    borderColor: 'transparent',
    justifyContent: 'flex-start',
    paddingHorizontal: 0,
  },
  danger: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
  },
  primaryPressed: {
    backgroundColor: colors.accentPressed,
  },
  otherPressed: {
    backgroundColor: colors.pressed,
  },
  disabled: {
    opacity: 0.45,
  },
  buttonText: {
    fontFamily: fonts.semibold,
    fontSize: 16,
  },
  buttonTextSmall: {
    fontSize: 14,
  },
  iconButton: {
    alignItems: 'center',
    borderRadius: 22,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  group: {
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginHorizontal: -gutter,
    paddingLeft: gutter,
  },
  divider: {
    backgroundColor: colors.divider,
    height: StyleSheet.hairlineWidth,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    minHeight: 60,
    paddingRight: 16,
    paddingVertical: 8,
  },
  sectionHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: -8,
    marginTop: 8,
    minHeight: 32,
  },
  sectionAction: {
    justifyContent: 'center',
    minHeight: 32,
  },
  sectionActionText: {
    color: colors.accent,
    fontFamily: fonts.semibold,
    fontSize: 14,
  },
  field: {
    gap: 6,
  },
  input: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 12,
    borderWidth: 1,
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 16,
    minHeight: 50,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  multiline: {
    minHeight: 200,
    textAlignVertical: 'top',
  },
  invalid: {
    borderColor: colors.danger,
  },
  banner: {
    alignItems: 'flex-start',
    backgroundColor: colors.noticeBackground,
    borderRadius: 12,
    flexDirection: 'row',
    gap: 10,
    padding: 12,
  },
  bannerText: {
    color: colors.noticeText,
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 20,
  },
  houseMark: {
    alignItems: 'center',
    backgroundColor: colors.wood,
    justifyContent: 'center',
  },
});
