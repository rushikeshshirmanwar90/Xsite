'use no memo'; // tr() must run again when the language changes

import { LanguagePicker } from '@/components/LanguagePicker';
import { useLanguage } from '@/i18n';
import { Colors, Radius, Shadow, Spacing, themed } from '@/constants/theme'
import { useAuth } from '@/contexts/AuthContext'
import { Ionicons } from '@expo/vector-icons'
import Constants from 'expo-constants'
import React, { useState } from 'react'
import { Alert, rawText, Text, toast, tr } from '@/i18n/native';
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import QRCode from 'react-native-qrcode-svg'

type IoniconName = keyof typeof Ionicons.glyphMap

const InfoRow = ({ icon, label, value }: { icon: IoniconName; label: string; value?: string | null }) => (
  <View style={styles.row} accessible accessibilityLabel={tr(`${label}: ${value || 'not set'}`)}>
    <View style={styles.rowIcon}>
      <Ionicons name={icon} size={18} color={Colors.primaryText} />
    </View>
    <View style={styles.rowText}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue} numberOfLines={1}>{value || '—'}</Text>
    </View>
  </View>
)

const openLink = async (url: string, fallback: string) => {
  try {
    await Linking.openURL(url)
  } catch {
    toast.error(fallback)
  }
}

// Customer profile: who they are, their QR for the builder, how to reach the builder, and logout.
export default function CustomerProfile() {
  useLanguage();
  const { user, logout, forceRefresh } = useAuth()
  const [refreshing, setRefreshing] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)

  const fullName = [user?.firstName, user?.lastName].filter(Boolean).join(' ')
  const initials = `${user?.firstName?.[0] ?? ''}${user?.lastName?.[0] ?? ''}`.toUpperCase() || '?'
  const builderName: string | null = user?.builderName || null
  const builderPhone: string | null = user?.builderPhone || null
  const builderEmail: string | null = user?.builderEmail || null
  const version = Constants.expoConfig?.version

  // Re-reads /api/customer/me (e.g. new builder details, or the QR once it's created)
  const onRefresh = async () => {
    setRefreshing(true)
    try {
      await forceRefresh()
    } finally {
      setRefreshing(false)
    }
  }

  const confirmLogout = () => {
    Alert.alert('Log out?', 'You will need your email and password to sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log out',
        style: 'destructive',
        onPress: async () => {
          setLoggingOut(true)
          try {
            await logout()
          } catch (error) {
            console.error('Logout error:', error)
            toast.error("Couldn't log out. Please try again.")
            setLoggingOut(false)
          }
        },
      },
    ])
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />
        }
      >
        <Text style={styles.screenTitle} accessibilityRole="header">Profile</Text>

        {/* Identity */}
        <View style={[styles.card, styles.identity]}>
          <View style={styles.avatar} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <Text style={styles.avatarText}>{initials}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.name} numberOfLines={1}>{rawText(fullName) || 'Customer'}</Text>
            <View style={styles.roleChip}>
              <Ionicons name="key-outline" size={12} color={Colors.primaryText} />
              <Text style={styles.roleText}>Home owner</Text>
            </View>
          </View>
        </View>

        {/* My QR: the builder scans this in xsite (Profile → Customers → Scan & Add) */}
        <Text style={styles.sectionHeading} accessibilityRole="header">My customer QR</Text>
        <View style={[styles.card, styles.qrCard]}>
          {user?.qrCodeData ? (
            <>
              <View
                style={styles.qrBox}
                accessible
                accessibilityRole="image"
                accessibilityLabel={tr("Your customer QR code. Show it to your builder.")}
              >
                <QRCode value={user.qrCodeData} size={188} color={Colors.textPrimary} backgroundColor="#FFFFFF" />
              </View>
              <Text style={styles.qrText}>
                Show this to {rawText(builderName) || 'your builder'} to add another flat or house to your account.
              </Text>
            </>
          ) : (
            <View style={styles.qrMissing}>
              <Ionicons name="qr-code-outline" size={32} color={Colors.textTertiary} />
              <Text style={styles.qrText}>Your QR code isn&apos;t ready yet. Pull down to refresh.</Text>
            </View>
          )}
        </View>

        {/* Account details */}
        <Text style={styles.sectionHeading} accessibilityRole="header">Account</Text>
        <View style={styles.card}>
          <InfoRow icon="mail-outline" label="Email" value={user?.email} />
          <View style={styles.divider} />
          <InfoRow icon="call-outline" label="Phone" value={user?.phoneNumber} />
        </View>
        <Text style={styles.hint}>To change these details, contact your builder.</Text>

        {/* Builder */}
        {!!builderName && (
          <>
            <Text style={styles.sectionHeading} accessibilityRole="header">Your builder</Text>
            <View style={styles.card}>
              <InfoRow icon="business-outline" label="Builder" value={builderName} />
              {(builderPhone || builderEmail) && (
                <View style={styles.contactRow}>
                  {!!builderPhone && (
                    <Pressable
                      onPress={() => openLink(`tel:${builderPhone}`, "Couldn't open the phone app")}
                      style={({ pressed }) => [styles.contactBtn, pressed && { opacity: 0.8 }]}
                      accessibilityRole="button"
                      accessibilityLabel={tr(`Call ${builderName}`)}
                    >
                      <Ionicons name="call" size={16} color={Colors.primaryText} />
                      <Text style={styles.contactText}>Call</Text>
                    </Pressable>
                  )}
                  {!!builderEmail && (
                    <Pressable
                      onPress={() => openLink(`mailto:${builderEmail}`, "Couldn't open the mail app")}
                      style={({ pressed }) => [styles.contactBtn, pressed && { opacity: 0.8 }]}
                      accessibilityRole="button"
                      accessibilityLabel={tr(`Email ${builderName}`)}
                    >
                      <Ionicons name="mail" size={16} color={Colors.primaryText} />
                      <Text style={styles.contactText}>Email</Text>
                    </Pressable>
                  )}
                </View>
              )}
            </View>
          </>
        )}

        <Text style={styles.sectionHeading} accessibilityRole="header">Language</Text>
        <LanguagePicker />

        <Pressable
          style={({ pressed }) => [styles.logoutButton, pressed && { opacity: 0.85 }]}
          onPress={confirmLogout}
          disabled={loggingOut}
          accessibilityRole="button"
          accessibilityLabel={tr("Log out")}
          accessibilityState={{ busy: loggingOut, disabled: loggingOut }}
        >
          {loggingOut ? (
            <ActivityIndicator color={Colors.errorText} />
          ) : (
            <Ionicons name="log-out-outline" size={20} color={Colors.errorText} />
          )}
          <Text style={styles.logoutText}>{loggingOut ? 'Logging out…' : 'Log out'}</Text>
        </Pressable>

        {!!version && <Text style={styles.version}>xsite v{version}</Text>}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = themed(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.md, paddingTop: Spacing.lg, paddingBottom: Spacing.xxl },
  screenTitle: { fontSize: 28, fontWeight: '700', color: Colors.textPrimary, marginBottom: Spacing.md },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    ...Shadow.sm,
  },
  identity: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.md },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 22, fontWeight: '700', color: Colors.onPrimary },
  name: { fontSize: 20, fontWeight: '700', color: Colors.textPrimary },
  roleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    marginTop: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.full,
    backgroundColor: Colors.primaryLight,
  },
  roleText: { fontSize: 12, fontWeight: '600', color: Colors.primaryText },
  sectionHeading: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: Spacing.lg,
    marginBottom: Spacing.sm,
  },
  qrCard: { alignItems: 'center', paddingVertical: Spacing.lg },
  qrBox: { padding: Spacing.sm + 4, backgroundColor: '#FFFFFF', borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.borderLight },
  qrMissing: { alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.md },
  qrText: { fontSize: 14, color: Colors.textSecondary, textAlign: 'center', marginTop: Spacing.md, lineHeight: 20, maxWidth: 300 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 60, paddingVertical: Spacing.sm },
  rowIcon: { width: 36, height: 36, borderRadius: Radius.md, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, minWidth: 0 },
  rowLabel: { fontSize: 12, color: Colors.textSecondary },
  rowValue: { fontSize: 15, fontWeight: '500', color: Colors.textPrimary, marginTop: 2 },
  divider: { height: 1, backgroundColor: Colors.borderLight, marginLeft: 36 + Spacing.md },
  hint: { fontSize: 13, color: Colors.textSecondary, marginTop: Spacing.sm, marginHorizontal: Spacing.xs },
  contactRow: { flexDirection: 'row', gap: Spacing.sm, paddingBottom: Spacing.md },
  contactBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.primary,
    backgroundColor: Colors.surface,
  },
  contactText: { fontSize: 15, fontWeight: '600', color: Colors.primaryText },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    minHeight: 52,
    marginTop: Spacing.xl,
    borderRadius: Radius.lg,
    backgroundColor: Colors.errorLight,
    borderWidth: 1,
    borderColor: Colors.errorBorder,
  },
  logoutText: { fontSize: 16, fontWeight: '600', color: Colors.errorText },
  version: { textAlign: 'center', fontSize: 12, color: Colors.textTertiary, marginTop: Spacing.md },
}))
