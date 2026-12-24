// components/customer/LinkCustomerModal.tsx
// Owner/admin form: give a flat's or house's buyer access to the customer app (customerlogin.md §4.4).
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Text, TextInput, toast, tr } from '@/i18n/native';
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Modal,
    Platform,
    ScrollView,
    StyleSheet,
    TouchableOpacity,
    View,
} from 'react-native';
import { Colors, themed } from '@/constants/theme';
import { linkCustomer, linkErrorMessage } from '@/services/customerLinkService';

export interface LinkCustomerTarget {
    buildingId: string;
    /** Set for a flat; omit for a row-house house */
    unitId?: string;
    /** Shown in the title, e.g. "Flat 302" or "House A-4" */
    label: string;
    /** Prefill from the booking's contact details, if any */
    prefill?: { name?: string | null; phone?: string | null; email?: string | null } | null;
}

interface Props {
    target: LinkCustomerTarget | null;
    onClose: () => void;
    onLinked: () => void;
}

const splitName = (full?: string | null) => {
    const parts = (full || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return { first: '', last: '' };
    if (parts.length === 1) return { first: parts[0], last: '' };
    return { first: parts.slice(0, -1).join(' '), last: parts[parts.length - 1] };
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const LinkCustomerModal: React.FC<Props> = ({ target, onClose, onLinked }) => {
    const [firstName, setFirstName] = useState('');
    const [lastName, setLastName] = useState('');
    const [phone, setPhone] = useState('');
    const [email, setEmail] = useState('');
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [saving, setSaving] = useState(false);

    // Prefill each time the form opens for a new flat/house
    useEffect(() => {
        if (!target) return;
        const { first, last } = splitName(target.prefill?.name);
        setFirstName(first);
        setLastName(last);
        setPhone((target.prefill?.phone || '').replace(/\D/g, '').slice(-10));
        setEmail((target.prefill?.email || '').trim());
        setErrors({});
        setSaving(false);
    }, [target]);

    const validate = () => {
        const next: Record<string, string> = {};
        if (!firstName.trim()) next.firstName = 'Enter the first name';
        if (!lastName.trim()) next.lastName = 'Enter the last name';
        if (phone.replace(/\D/g, '').length < 10) {
            next.phone = 'Enter a 10-digit mobile number';
        }
        if (!EMAIL_RE.test(email.trim())) next.email = 'Enter a valid email address';
        setErrors(next);
        return Object.keys(next).length === 0;
    };

    const handleSubmit = async () => {
        if (!target || saving || !validate()) return;
        setSaving(true);
        try {
            const { data, message } = await linkCustomer({
                buildingId: target.buildingId,
                unitId: target.unitId,
                firstName: firstName.trim(),
                lastName: lastName.trim(),
                phoneNumber: phone.replace(/\D/g, '').slice(-10),
                email: email.trim().toLowerCase(),
            });
            if (data?.alreadyLinked) {
                toast.success('Already linked to this customer');
            } else if (data?.customer?.hasLogin === false) {
                toast.success(message || 'Customer linked', {
                    description: `${data.customer.email} can now sign in to the app. They'll verify their email with a code and set a password.`,
                });
            } else {
                toast.success(message || 'Customer linked');
            }
            onLinked();
            onClose();
        } catch (error: any) {
            toast.error(linkErrorMessage(error, 'Could not link the customer'));
        } finally {
            setSaving(false);
        }
    };

    const field = (
        label: string,
        key: string,
        value: string,
        onChange: (v: string) => void,
        extra: Partial<React.ComponentProps<typeof TextInput>> = {}
    ) => (
        <View style={styles.field}>
            <Text style={styles.label}>{label}</Text>
            <TextInput
                style={[styles.input, errors[key] && styles.inputError]}
                value={value}
                onChangeText={(v) => {
                    onChange(v);
                    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: '' }));
                }}
                editable={!saving}
                placeholderTextColor={Colors.textTertiary}
                accessibilityLabel={tr(label)}
                {...extra}
            />
            {!!errors[key] && <Text style={styles.errorText}>{errors[key]}</Text>}
        </View>
    );

    return (
        <Modal visible={!!target} animationType="slide" transparent onRequestClose={onClose}>
            <KeyboardAvoidingView
                style={styles.overlay}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
                <View style={styles.sheet}>
                    <View style={styles.header}>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.title}>Link customer</Text>
                            {!!target && <Text style={styles.subtitle}>{target.label}</Text>}
                        </View>
                        <TouchableOpacity onPress={onClose} style={styles.close} accessibilityLabel={tr("Close")}>
                            <Ionicons name="close" size={22} color={Colors.textSecondary} />
                        </TouchableOpacity>
                    </View>

                    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
                        <View style={styles.note}>
                            <Ionicons name="information-circle-outline" size={18} color={Colors.primaryText} />
                            <Text style={styles.noteText}>
                                The buyer signs in to this app with this email and follows their home's
                                progress. They only see what they own.
                            </Text>
                        </View>

                        <View style={styles.row}>
                            <View style={{ flex: 1 }}>
                                {field('First name', 'firstName', firstName, setFirstName, { placeholder: 'Rahul', autoCapitalize: 'words' })}
                            </View>
                            <View style={{ flex: 1 }}>
                                {field('Last name', 'lastName', lastName, setLastName, { placeholder: 'Patil', autoCapitalize: 'words' })}
                            </View>
                        </View>
                        {field('Mobile number', 'phone', phone, setPhone, {
                            placeholder: '10-digit mobile',
                            keyboardType: 'phone-pad',
                            maxLength: 14,
                        })}
                        {field('Email', 'email', email, setEmail, {
                            placeholder: 'buyer@example.com',
                            keyboardType: 'email-address',
                            autoCapitalize: 'none',
                            autoCorrect: false,
                        })}
                    </ScrollView>

                    <View style={styles.footer}>
                        <TouchableOpacity style={styles.cancel} onPress={onClose} disabled={saving}>
                            <Text style={styles.cancelText}>Cancel</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.submit, saving && { opacity: 0.7 }]}
                            onPress={handleSubmit}
                            disabled={saving}
                        >
                            {saving ? (
                                <ActivityIndicator color={Colors.onPrimary} size="small" />
                            ) : (
                                <Text style={styles.submitText}>Link customer</Text>
                            )}
                        </TouchableOpacity>
                    </View>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
};

const styles = themed(() => StyleSheet.create({
    overlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.5)', justifyContent: 'flex-end' },
    sheet: {
        backgroundColor: Colors.surfaceElevated,
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
        maxHeight: '90%',
        width: '100%',
        maxWidth: 560,
        alignSelf: 'center',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 20,
        paddingTop: 18,
        paddingBottom: 12,
        borderBottomWidth: 1,
        borderBottomColor: Colors.separator,
    },
    title: { fontSize: 18, fontWeight: '700', color: Colors.textPrimary },
    subtitle: { fontSize: 14, color: Colors.textSecondary, marginTop: 2 },
    close: { padding: 6 },
    body: { padding: 20, gap: 4 },
    note: {
        flexDirection: 'row',
        gap: 8,
        backgroundColor: Colors.primaryLight,
        borderRadius: 10,
        padding: 12,
        marginBottom: 12,
    },
    noteText: { flex: 1, fontSize: 13, lineHeight: 18, color: Colors.primaryText },
    row: { flexDirection: 'row', gap: 12 },
    field: { marginBottom: 12 },
    label: { fontSize: 13, fontWeight: '600', color: Colors.textPrimary, marginBottom: 6 },
    input: {
        borderWidth: 1,
        borderColor: Colors.border,
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: Platform.OS === 'ios' ? 12 : 10,
        fontSize: 15,
        color: Colors.textPrimary,
        backgroundColor: Colors.surfaceElevated,
    },
    inputError: { borderColor: Colors.error },
    errorText: { fontSize: 12, color: Colors.errorText, marginTop: 4 },
    footer: {
        flexDirection: 'row',
        gap: 12,
        padding: 16,
        borderTopWidth: 1,
        borderTopColor: Colors.separator,
    },
    cancel: {
        flex: 1,
        paddingVertical: 14,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: Colors.border,
        alignItems: 'center',
    },
    cancelText: { fontSize: 15, fontWeight: '600', color: Colors.textPrimary },
    submit: {
        flex: 1.4,
        paddingVertical: 14,
        borderRadius: 10,
        backgroundColor: Colors.primary,
        alignItems: 'center',
        justifyContent: 'center',
    },
    submitText: { fontSize: 15, fontWeight: '700', color: Colors.onPrimary },
}));

export default LinkCustomerModal;
