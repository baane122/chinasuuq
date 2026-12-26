import { useI18n } from "@/lib/i18n";
import React, { useState } from "react";
import { GlassFace, GlassPressable } from "@/components/ui/Glass";
import {
  View,
  TextInput,
  StyleSheet,
  ViewStyle,
  TextInputProps,
} from "react-native";
import { Search, X } from "lucide-react-native";
import { COLORS, SPACING, FONTS } from "@/lib/theme";

interface SearchBarProps extends Omit<TextInputProps, "style"> {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  style?: ViewStyle;
}

export function SearchBar({
  value,
  onChangeText,
  placeholder,
  style,
  onFocus,
  onBlur,
  ...rest
}: SearchBarProps) {
  const [focused, setFocused] = useState(false);
  const so = useI18n().locale === "so";
  return (
    <View style={[styles.container, style, focused && styles.focused]}>
      <GlassFace radius={25} />
      <Search size={18} color={COLORS.gray600} style={styles.searchIcon} />
      <TextInput
        style={styles.input}
        onFocus={(event) => { setFocused(true); onFocus?.(event); }}
        onBlur={(event) => { setFocused(false); onBlur?.(event); }}
        accessibilityLabel={placeholder ?? (so ? "Raadi alaab" : "Search products")}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder ?? (so ? "Raadi alaab" : "Search products")}
        placeholderTextColor={COLORS.gray600}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        {...rest}
      />
      {value.length > 0 && (
        <GlassPressable
          accessibilityRole="button"
          accessibilityLabel={so ? "Tirtir raadinta" : "Clear search"}
          style={styles.clearButton}
          onPress={() => onChangeText("")}
        >
          <X size={16} color={COLORS.gray600} />
        </GlassPressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.white,
    borderRadius: 25,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: SPACING.md,
    minHeight: 50, paddingRight: 3,
  },
  focused: { borderColor: COLORS.primary },
  searchIcon: {
    marginRight: SPACING.sm,
  },
  input: {
    flex: 1,
    fontSize: 15,
    fontFamily: FONTS.regular,
    color: COLORS.black,
    outlineWidth: 0, outlineStyle: "solid", minWidth: 0, minHeight: 44,
  },
  clearButton: {
    borderRadius: 22, height: 44, width: 44, marginLeft: SPACING.sm,
    alignItems: "center",
    justifyContent: "center",
  },
});
