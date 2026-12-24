// components/AddStaffModalWithVerification.tsx
import { roles } from '@/data/staff';
import { AddStaffModalProps, Staff } from '@/types/staff';
import { emailService } from '@/services/emailService';
import { Ionicons } from '@expo/vector-icons';
import React, { useState, useRef } from 'react';
import { Alert, rawText, Text, TextInput } from '@/i18n/native';
import {
    Modal,
    ScrollView,
    StyleSheet,
    TouchableOpacity,
    View,
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
} from 'react-native';
import { Colors, themed } from '@/constants/theme';

const AddStaffModalWithVerification: React.FC<AddStaffModalProps> = ({ visible, onClose, onAdd, companyName = 'Your Company' }) => {
    const [firstName, setFirstName] = useState('');
    const [lastName, setLastName] = useState('');
    const [phoneNumber, setPhoneNumber] = useState('');
    const [email, setEmail] = useState('');
    const [role, setRole] = useState('');
    const [showRoleDropdown, setShowRoleDropdown] = useState(false);
    
    // Simplified verification states
    const [otp, setOtp] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [isEmailVerified, setIsEmailVerified] = useState(false);
    const [showOtpInput, setShowOtpInput] = useState(false);
    const [otpSent, setOtpSent] = useState(false);
    
    // Create ref for OTP input
    const otpInputRef = useRef<TextInput>(null);

    const validateEmail = (email: string): boolean => {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        return emailRegex.test(email);
    };

    const validatePhone = (phone: string): boolean => {
        const phoneRegex = /^[\+]?[0-9\s\-\(\)]{10,15}$/;
        return phoneRegex.test(phone.replace(/\s/g, ''));
    };

    const validateForm = (): boolean => {
        if (!firstName.trim()) {
            Alert.alert('Error', 'Please enter first name');
            return false;
        }
        if (!lastName.trim()) {
            Alert.alert('Error', 'Please enter last name');
            return false;
        }
        if (!phoneNumber.trim()) {
            Alert.alert('Error', 'Please enter phone number');
            return false;
        }
        if (!validatePhone(phoneNumber)) {
            Alert.alert('Error', 'Please enter a valid phone number');
            return false;
        }
        if (!email.trim()) {
            Alert.alert('Error', 'Please enter email address');
            return false;
        }
        if (!validateEmail(email)) {
            Alert.alert('Error', 'Please enter a valid email address');
            return false;
        }
        if (!role) {
            Alert.alert('Error', 'Please select a role');
            return false;
        }
        return true;
    };

    const handleSendOTP = async () => {
        if (!validateForm()) {
            return;
        }

        setIsLoading(true);
        try {
            console.log('📧 Sending OTP to:', email);
            
            const otpPayload = {
                email: email.trim().toLowerCase(),
                staffName: `${firstName.trim()} ${lastName.trim()}`,
                companyName: companyName
            };

            const success = await emailService.sendOTPEmail(otpPayload);
            
            if (success) {
                setOtpSent(true);
                setShowOtpInput(true);
                Alert.alert(
                    'Verification Code Sent',
                    `A 6-digit verification code has been sent to ${email}. Please enter it below.`,
                    [{ text: 'OK', onPress: () => {
                        // Focus the OTP input after alert is dismissed
                        setTimeout(() => {
                            otpInputRef.current?.focus();
                        }, 100);
                    }}]
                );
            } else {
                Alert.alert('Error', 'Failed to send verification email. Please try again.');
            }
        } catch (error) {
            console.error('❌ Error sending OTP:', error);
            Alert.alert('Error', 'Failed to send verification email. Please try again.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleVerifyOTP = async () => {
        if (!otp.trim()) {
            Alert.alert('Error', 'Please enter the verification code');
            return;
        }

        if (otp.trim().length !== 6) {
            Alert.alert('Error', 'Please enter a valid 6-digit verification code');
            return;
        }

        setIsLoading(true);
        try {
            console.log('🔐 Verifying OTP with backend...');
            console.log('🔍 Entered OTP:', otp.trim());
            console.log('📧 Email:', email.trim().toLowerCase());
            
            // Use the backend verification API
            const success = await emailService.verifyOTP(email.trim().toLowerCase(), otp.trim());
            
            if (success) {
                console.log('✅ OTP verified successfully (backend validation)');
                setIsEmailVerified(true);
                Alert.alert(
                    'Email Verified!',
                    'Your email has been successfully verified.',
                    [{ text: 'OK' }]
                );
            } else {
                console.log('❌ Invalid OTP (backend validation)');
                Alert.alert('Error', 'Invalid verification code. Please try again.');
                setOtp('');
            }
        } catch (error) {
            console.error('❌ Error verifying OTP:', error);
            Alert.alert('Error', 'Failed to verify code. Please try again.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleSubmit = () => {
        if (!isEmailVerified) {
            Alert.alert('Error', 'Please verify your email address first');
            return;
        }

        const newStaff: Staff = {
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            phoneNumber: phoneNumber.trim(),
            email: email.trim().toLowerCase(),
            role,
            assignedProjects: [] // This will be an empty array of ProjectAssignment objects
        };

        console.log('✅ Adding verified staff:', newStaff);
        onAdd(newStaff);
        resetForm();
        onClose();
    };

    const resetForm = () => {
        setFirstName('');
        setLastName('');
        setPhoneNumber('');
        setEmail('');
        setRole('');
        setOtp('');
        setShowRoleDropdown(false);
        setIsEmailVerified(false);
        setShowOtpInput(false);
        setOtpSent(false);
    };

    const handleClose = () => {
        resetForm();
        onClose();
    };

    return (
        <Modal visible={visible} animationType="slide" transparent>
            <KeyboardAvoidingView 
                style={styles.modalOverlay}
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            >
                <View style={styles.modalContent}>
                    <View style={styles.modalHeader}>
                        <Text style={styles.modalTitle}>Add New Staff Member</Text>
                        <TouchableOpacity onPress={handleClose}>
                            <Ionicons name="close" size={24} color={Colors.textPrimary} />
                        </TouchableOpacity>
                    </View>

                    <ScrollView style={styles.form} showsVerticalScrollIndicator={false}>
                        {/* First Name */}
                        <View style={styles.inputGroup}>
                            <Text style={styles.label}>First Name *</Text>
                            <View style={styles.inputContainer}>
                                <Ionicons name="person-outline" size={20} color={Colors.textSecondary} style={styles.inputIcon} />
                                <TextInput
                                    style={styles.input}
                                    value={firstName}
                                    onChangeText={setFirstName}
                                    placeholder="Enter first name"
                                    placeholderTextColor={Colors.textTertiary}
                                />
                            </View>
                        </View>

                        {/* Last Name */}
                        <View style={styles.inputGroup}>
                            <Text style={styles.label}>Last Name *</Text>
                            <View style={styles.inputContainer}>
                                <Ionicons name="person-outline" size={20} color={Colors.textSecondary} style={styles.inputIcon} />
                                <TextInput
                                    style={styles.input}
                                    value={lastName}
                                    onChangeText={setLastName}
                                    placeholder="Enter last name"
                                    placeholderTextColor={Colors.textTertiary}
                                />
                            </View>
                        </View>

                        {/* Phone Number */}
                        <View style={styles.inputGroup}>
                            <Text style={styles.label}>Phone Number *</Text>
                            <View style={styles.inputContainer}>
                                <Ionicons name="call-outline" size={20} color={Colors.textSecondary} style={styles.inputIcon} />
                                <TextInput
                                    style={styles.input}
                                    value={phoneNumber}
                                    onChangeText={setPhoneNumber}
                                    placeholder="+91 98765 43210"
                                    placeholderTextColor={Colors.textTertiary}
                                    keyboardType="phone-pad"
                                />
                            </View>
                        </View>

                        {/* Email Address */}
                        <View style={styles.inputGroup}>
                            <Text style={styles.label}>Email Address *</Text>
                            <View style={styles.inputContainer}>
                                <Ionicons name="mail-outline" size={20} color={Colors.textSecondary} style={styles.inputIcon} />
                                <TextInput
                                    style={styles.input}
                                    value={email}
                                    onChangeText={setEmail}
                                    placeholder="name@company.com"
                                    placeholderTextColor={Colors.textTertiary}
                                    keyboardType="email-address"
                                    autoCapitalize="none"
                                />
                            </View>
                        </View>

                        {/* Role */}
                        <View style={styles.inputGroup}>
                            <Text style={styles.label}>Role *</Text>
                            <TouchableOpacity
                                style={styles.dropdown}
                                onPress={() => setShowRoleDropdown(!showRoleDropdown)}
                            >
                                <Ionicons name="briefcase-outline" size={20} color={Colors.textSecondary} style={styles.inputIcon} />
                                <Text style={role ? styles.dropdownText : styles.dropdownPlaceholder}>
                                    {role || 'Select role'}
                                </Text>
                                <Ionicons
                                    name={showRoleDropdown ? "chevron-up" : "chevron-down"}
                                    size={20}
                                    color={Colors.textSecondary}
                                />
                            </TouchableOpacity>

                            {showRoleDropdown && (
                                <View style={styles.dropdownList}>
                                    <ScrollView style={styles.dropdownScroll} nestedScrollEnabled>
                                        {roles.map((roleOption, index) => (
                                            <TouchableOpacity
                                                key={index}
                                                style={[
                                                    styles.dropdownItem,
                                                    role === roleOption && styles.selectedDropdownItem
                                                ]}
                                                onPress={() => {
                                                    setRole(roleOption);
                                                    setShowRoleDropdown(false);
                                                }}
                                            >
                                                <Text style={[
                                                    styles.dropdownItemText,
                                                    role === roleOption && styles.selectedDropdownItemText
                                                ]}>
                                                    {roleOption}
                                                </Text>
                                                {role === roleOption && (
                                                    <Ionicons name="checkmark" size={16} color={Colors.primaryText} />
                                                )}
                                            </TouchableOpacity>
                                        ))}
                                    </ScrollView>
                                </View>
                            )}
                        </View>

                        {/* Email Verification Section */}
                        <View style={styles.verificationSection}>
                            <Text style={styles.verificationLabel}>Email Verification</Text>
                            
                            {/* Send Verification Button */}
                            {!otpSent ? (
                                <TouchableOpacity 
                                    style={[styles.verifyButton, isLoading && styles.disabledButton]} 
                                    onPress={handleSendOTP}
                                    disabled={isLoading}
                                >
                                    <View style={[styles.verifyButtonGradient, { backgroundColor: isLoading ? Colors.textTertiary : Colors.primary }]}>
                                        {isLoading ? (
                                            <ActivityIndicator size="small" color="white" />
                                        ) : (
                                            <Ionicons name="mail" size={18} color="white" />
                                        )}
                                        <Text style={styles.verifyButtonText}>
                                            {isLoading ? 'Sending...' : 'Send Verification Code'}
                                        </Text>
                                    </View>
                                </TouchableOpacity>
                            ) : (
                                <View style={styles.sentContainer}>
                                    <View style={styles.sentMessage}>
                                        <Ionicons name="checkmark-circle" size={20} color={Colors.successText} />
                                        <Text style={styles.sentText}>Verification code sent to {rawText(email)}</Text>
                                    </View>
                                    <TouchableOpacity 
                                        style={styles.resendButton} 
                                        onPress={handleSendOTP}
                                        disabled={isLoading}
                                    >
                                        <Ionicons name="refresh-outline" size={16} color={Colors.primaryText} />
                                        <Text style={styles.resendText}>Resend</Text>
                                    </TouchableOpacity>
                                </View>
                            )}

                            {/* OTP Input Field - Shows after verification code is sent */}
                            {showOtpInput && (
                                <View style={styles.otpContainer}>
                                    <Text style={styles.otpLabel}>Enter 6-digit verification code</Text>
                                    <View style={styles.otpInputContainer}>
                                        <TextInput
                                            ref={otpInputRef}
                                            style={styles.otpInput}
                                            value={otp}
                                            onChangeText={(text) => {
                                                const numericText = text.replace(/[^0-9]/g, '').slice(0, 6);
                                                setOtp(numericText);
                                            }}
                                            keyboardType="number-pad"
                                            maxLength={6}
                                            placeholder="000000"
                                            placeholderTextColor={Colors.textTertiary}
                                            textAlign="center"
                                        />
                                        {otp.length === 6 && (
                                            <TouchableOpacity 
                                                style={styles.verifyOtpButton}
                                                onPress={handleVerifyOTP}
                                                disabled={isLoading}
                                            >
                                                {isLoading ? (
                                                    <ActivityIndicator size="small" color={Colors.successText} />
                                                ) : (
                                                    <Ionicons name="checkmark" size={20} color={Colors.successText} />
                                                )}
                                            </TouchableOpacity>
                                        )}
                                    </View>
                                    
                                    {/* Verification Status */}
                                    {isEmailVerified && (
                                        <View style={styles.verifiedContainer}>
                                            <Ionicons name="checkmark-circle" size={16} color={Colors.successText} />
                                            <Text style={styles.verifiedText}>Email verified successfully!</Text>
                                        </View>
                                    )}
                                </View>
                            )}
                        </View>
                    </ScrollView>

                    {/* Modal Actions */}
                    <View style={styles.modalActions}>
                        <TouchableOpacity style={styles.cancelButton} onPress={handleClose}>
                            <Text style={styles.cancelButtonText}>Cancel</Text>
                        </TouchableOpacity>
                        <TouchableOpacity 
                            style={[
                                styles.submitButton, 
                                (!isEmailVerified || isLoading) && styles.disabledButton
                            ]} 
                            onPress={handleSubmit}
                            disabled={!isEmailVerified || isLoading}
                        >
                            <View style={[styles.submitButtonGradient, { backgroundColor: (!isEmailVerified || isLoading) ? Colors.textTertiary : Colors.primary }]}>
                                <Ionicons name="add" size={18} color="white" />
                                <Text style={styles.submitButtonText}>Add Staff</Text>
                            </View>
                        </TouchableOpacity>
                    </View>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
};

const styles = themed(() => (StyleSheet.create({
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    modalContent: {
        backgroundColor: 'white',
        margin: 20,
        borderRadius: 20,
        width: '90%',
        maxHeight: '85%',
        flex: 0,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.15,
        shadowRadius: 20,
        elevation: 10,
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 20,
        paddingTop: 20,
        paddingBottom: 16,
        borderBottomWidth: 1,
        borderBottomColor: Colors.borderLight,
    },
    modalTitle: {
        fontSize: 19,
        fontWeight: '700',
        color: Colors.textPrimary,
    },
    form: {
        paddingHorizontal: 20,
        maxHeight: 500,
    },
    inputGroup: {
        marginBottom: 20,
    },
    label: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 8,
    },
    inputContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.background,
        borderWidth: 1,
        borderColor: Colors.border,
        borderRadius: 12,
        paddingHorizontal: 12,
        height: 48,
    },
    inputIcon: {
        marginRight: 8,
    },
    input: {
        flex: 1,
        fontSize: 16,
        color: Colors.textPrimary,
    },
    dropdown: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.background,
        borderWidth: 1,
        borderColor: Colors.border,
        borderRadius: 12,
        paddingHorizontal: 12,
        height: 48,
    },
    dropdownText: {
        flex: 1,
        fontSize: 16,
        color: Colors.textPrimary,
    },
    dropdownPlaceholder: {
        flex: 1,
        fontSize: 16,
        color: Colors.textTertiary,
    },
    dropdownList: {
        backgroundColor: 'white',
        borderWidth: 1,
        borderColor: Colors.border,
        borderRadius: 12,
        marginTop: 4,
        maxHeight: 200,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.1,
        shadowRadius: 8,
        elevation: 8,
    },
    dropdownScroll: {
        maxHeight: 200,
    },
    dropdownItem: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: Colors.borderLight,
    },
    selectedDropdownItem: {
        backgroundColor: Colors.primaryLight,
    },
    dropdownItemText: {
        fontSize: 16,
        color: Colors.textPrimary,
        flex: 1,
    },
    selectedDropdownItemText: {
        color: Colors.primaryText,
        fontWeight: '500',
    },
    // NEW VERIFICATION SECTION STYLES
    verificationSection: {
        marginTop: 20,
        marginBottom: 20,
        padding: 16,
        backgroundColor: Colors.background,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    verificationLabel: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 12,
    },
    verifyButton: {
        borderRadius: 12,
        marginBottom: 12,
    },
    verifyButtonGradient: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        paddingHorizontal: 16,
        borderRadius: 12,
        gap: 8,
    },
    verifyButtonText: {
        color: 'white',
        fontSize: 14,
        fontWeight: '600',
    },
    sentContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 12,
    },
    sentMessage: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
        gap: 8,
    },
    sentText: {
        fontSize: 14,
        color: Colors.successText,
        fontWeight: '500',
        flex: 1,
    },
    resendButton: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 8,
        gap: 4,
    },
    resendText: {
        fontSize: 14,
        color: Colors.primaryText,
        fontWeight: '500',
    },
    otpContainer: {
        marginTop: 12,
    },
    otpLabel: {
        fontSize: 14,
        fontWeight: '500',
        color: Colors.textPrimary,
        marginBottom: 8,
    },
    otpInputContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    otpInput: {
        flex: 1,
        backgroundColor: Colors.surface,
        borderWidth: 2,
        borderColor: Colors.primary,
        borderRadius: 12,
        paddingHorizontal: 16,
        paddingVertical: 12,
        fontSize: 22,
        fontWeight: '700',
        color: Colors.textPrimary,
        textAlign: 'center',
        letterSpacing: 8,
        minHeight: 48,
    },
    verifyOtpButton: {
        width: 48,
        height: 48,
        borderRadius: 12,
        backgroundColor: Colors.successLight,
        borderWidth: 2,
        borderColor: Colors.success,
        alignItems: 'center',
        justifyContent: 'center',
    },
    verifiedContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 8,
        paddingHorizontal: 12,
        paddingVertical: 6,
        backgroundColor: Colors.successLight,
        borderRadius: 8,
        gap: 6,
    },
    verifiedText: {
        fontSize: 14,
        color: Colors.successText,
        fontWeight: '500',
    },
    modalActions: {
        flexDirection: 'row',
        paddingHorizontal: 20,
        paddingVertical: 20,
        gap: 12,
    },
    cancelButton: {
        flex: 1,
        paddingVertical: 12,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: Colors.border,
        alignItems: 'center',
        backgroundColor: 'white',
    },
    cancelButtonText: {
        fontSize: 16,
        color: Colors.textSecondary,
        fontWeight: '600',
    },
    submitButton: {
        flex: 1,
        borderRadius: 12,
    },
    disabledButton: {
        opacity: 0.6,
    },
    submitButtonGradient: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        borderRadius: 12,
        gap: 6,
    },
    submitButtonText: {
        color: 'white',
        fontSize: 16,
        fontWeight: '600',
    },
})));

export default AddStaffModalWithVerification;