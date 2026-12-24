import { Colors, themed } from '@/constants/theme';
import React, { useState } from 'react';
import { rawText, Text, TextInput, tr } from '@/i18n/native';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, TouchableOpacity, View } from 'react-native';

interface Props {
    visible: boolean;
    amountText: string;
    payeeName: string;
    busy: boolean;
    error: string | null;
    onCancel: () => void;
    onConfirm: (reason: string) => void;
}

/** Owner or admin: reverse a payment with a reason. Both entries stay in the list. */
const ReversePaymentModal: React.FC<Props> = (props) => (props.visible ? <ReverseDialog {...props} /> : null);

// Mounted only while open, so the reason always starts empty
const ReverseDialog: React.FC<Props> = ({ amountText, payeeName, busy, error, onCancel, onConfirm }) => {
    const [reason, setReason] = useState('');
    const ready = reason.trim().length > 0 && !busy;

    return (
        <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
            <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
                <Pressable style={StyleSheet.absoluteFill} onPress={busy ? undefined : onCancel} accessibilityLabel={tr("Close")} />
                <View style={styles.card}>
                    <Text style={styles.title}>Reverse this payment?</Text>
                    <Text style={styles.body}>
                        {amountText} paid to {rawText(payeeName)} is undone: the bills it paid are due again. Both entries stay in the list.
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={reason}
                        onChangeText={setReason}
                        placeholder="Why? (required)"
                        placeholderTextColor={Colors.textTertiary}
                        multiline
                        maxLength={300}
                        editable={!busy}
                        accessibilityLabel={tr("Reason for the reversal")}
                    />
                    {!!error && <Text style={styles.error}>{error}</Text>}
                    <View style={styles.buttons}>
                        <TouchableOpacity onPress={onCancel} disabled={busy} style={styles.cancel} accessibilityRole="button">
                            <Text style={styles.cancelText}>Keep it</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            onPress={() => onConfirm(reason)}
                            disabled={!ready}
                            style={[styles.confirm, !ready && { opacity: 0.5 }]}
                            accessibilityRole="button"
                            accessibilityLabel={tr("Reverse payment")}
                        >
                            {busy ? <ActivityIndicator size="small" color={Colors.onPrimary} /> : <Text style={styles.confirmText}>Reverse</Text>}
                        </TouchableOpacity>
                    </View>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
};

const styles = themed(() => StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
    card: { backgroundColor: Colors.surfaceElevated, borderRadius: 16, padding: 18, gap: 10 },
    title: { fontSize: 17, fontWeight: '700', color: Colors.textPrimary },
    body: { fontSize: 13, color: Colors.textSecondary, lineHeight: 18 },
    input: { minHeight: 70, borderWidth: 1, borderColor: Colors.border, borderRadius: 10, padding: 10, fontSize: 14, color: Colors.textPrimary, textAlignVertical: 'top' },
    error: { fontSize: 13, color: Colors.errorText },
    buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 4 },
    cancel: { paddingVertical: 10, paddingHorizontal: 14 },
    cancelText: { fontSize: 14, fontWeight: '700', color: Colors.primaryText },
    confirm: { minWidth: 96, alignItems: 'center', backgroundColor: Colors.errorText, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 16 },
    confirmText: { fontSize: 14, fontWeight: '700', color: Colors.onPrimary },
}));

export default ReversePaymentModal;
