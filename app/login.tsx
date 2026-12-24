'use no memo'; // tr() must run again when the language changes

import { VENDOR_MODULE } from '@/constants/features';
import Loading from '@/components/Loading';
import {
    AUTH_FORM_MAX_WIDTH,
    AUTH_GUTTER,
    AuthButton,
    AuthEmphasis,
    AuthHeading,
    BlueprintBackdrop,
    BrandMark,
    IOS_PASSWORD_RULES,
    isPasswordValid,
    PasswordChecklist,
    signalError,
    signalSuccess,
} from '@/components/auth/AuthUI';
import { LanguagePicker } from '@/components/LanguagePicker';
import { useLanguage } from '@/i18n';
import CustomTextInput from '@/components/common/CustomTextInput';
import { Colors, themed } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { addPassword, confirmMail, findUserType, forgetPassword, getUser, login, sendOtp, verifyOtp } from '@/functions/login';
import { setAuthToken } from '@/utils/axiosConfig';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Text, toast, tr } from '@/i18n/native';
import {
    ActivityIndicator,
    BackHandler,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StyleSheet,
    View,
} from 'react-native';
import Animated, { FadeIn, FadeInRight } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

type Step = 'email' | 'otp' | 'password';

export default function LoginScreen() {
    useLanguage();
    const router = useRouter();
    const { checkAuthStatus } = useAuth();
    const scrollViewRef = useRef<ScrollView>(null);

    const [mountLoading, setMountLoading] = useState<boolean>(true);
    const [currentStep, setCurrentStep] = useState<Step>('email');
    const [email, setEmail] = useState('');
    const [otp, setOtp] = useState('');
    // Proof from the server that the emailed code was correct; needed to set the password
    const [resetToken, setResetToken] = useState('');
    const [password, setPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const [isVerified, setIsVerified] = useState(false);
    const [userType, setUserType] = useState('');
    const [isNavigating, setIsNavigating] = useState(false);

    // Inline feedback, shown under the field it's about
    const [emailError, setEmailError] = useState('');
    const [otpError, setOtpError] = useState('');
    const [otpNotice, setOtpNotice] = useState('');
    const [passwordError, setPasswordError] = useState('');
    const [showPasswordRules, setShowPasswordRules] = useState(false);
    const [resending, setResending] = useState(false);
    const [sendingReset, setSendingReset] = useState(false);
    // Set after Forgot Password, so the code and password steps say "reset"
    const [isPasswordReset, setIsPasswordReset] = useState(false);

    const goToEmailStep = () => {
        setPassword('');
        setOtp('');
        setOtpError('');
        setOtpNotice('');
        setPasswordError('');
        setShowPasswordRules(false);
        setIsVerified(false);
        setIsPasswordReset(false);
        setCurrentStep('email');
    };

    useEffect(() => {
        // Just check if we should show loading, don't navigate
        // Let the root layout handle navigation based on auth state
        const checkLogin = async () => {
            try {
                const res = await AsyncStorage.getItem("user")
                if (res) {
                    // User is already logged in, let AuthContext handle navigation
                    console.log('User already logged in, waiting for AuthContext...');
                }
                // Always set loading to false, let AuthContext handle navigation
                setMountLoading(false);
            } catch (error) {
                console.error('Error checking login:', error);
                setMountLoading(false);
            }
        }
        checkLogin();
    }, [])

    // Android's back button steps back through the flow instead of leaving it
    useEffect(() => {
        if (currentStep === 'email') return;
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
            goToEmailStep();
            return true;
        });
        return () => subscription.remove();
    }, [currentStep]);

    if (mountLoading) {
        return <Loading />
    }

    const flagError = (setError: (message: string) => void, message: string) => {
        setError(message);
        signalError(message);
    };

    // Keeps the field and its button above the keyboard
    const scrollToForm = () => {
        setTimeout(() => {
            scrollViewRef.current?.scrollToEnd({ animated: true });
        }, 100);
    };

    const handleGenerateOTP = async () => {
        if (!email.trim() || !email.includes('@')) {
            flagError(setEmailError, 'Enter a valid email address, like name@company.com.');
            return;
        }

        setLoading(true);
        try {
            const check = await confirmMail(email);

            console.log(check);
            console.log(check.userType)

            // ✅ FIX: Check if user exists in database first
            if (!check.isUser) {
                flagError(setEmailError, 'No account found with this email. Check it for typos.');
                return;
            }

            setUserType(check.userType)
            if (!check.verified) {
                // User exists but has no password yet - the server emails a code
                const sent = await sendOtp(email);
                if (sent.success) {
                    setCurrentStep('otp');
                } else {
                    toast.error(sent.error || "Couldn't send the code. Try again.")
                }
            } else {
                // User exists and is verified - go to password login
                setIsVerified(true);
                setCurrentStep('password')
            }
        } catch (error) {
            toast.error("Couldn't check this email. Try again.");
            console.log(error)
        } finally {
            setLoading(false);
        }
    };

    const handleResendOTP = async () => {
        setResending(true);
        try {
            const sent = await sendOtp(email);
            if (sent.success) {
                setOtp('');
                setOtpError('');
                setOtpNotice('New code sent. Earlier codes no longer work.');
                signalSuccess('New code sent');
            } else {
                toast.error(sent.error || "Couldn't send the code. Try again.");
            }
        } finally {
            setResending(false);
        }
    };

    const handleVerifyOTP = async () => {
        if (!otp.trim() || otp.length !== 6) {
            flagError(setOtpError, 'Enter the 6-digit code from the email.');
            return;
        }

        setLoading(true);
        try {
            // The server checks the code (limited attempts) and returns a reset token
            const result = await verifyOtp(email, otp.trim());
            if (result.success && result.resetToken) {
                setResetToken(result.resetToken);
                signalSuccess();
                setOtpNotice('');
                setCurrentStep('password');
            } else {
                // Stay on this step so the user can try again or resend
                flagError(setOtpError, result.error || "That code doesn't match. Check the latest email or resend the code.");
            }
        } catch (error) {
            flagError(setOtpError, "That code doesn't match. Check the latest email or resend the code.");
            // ✅ Stay on OTP step if there's an error
        } finally {
            setLoading(false);
        }
    };

    const handleSetPassword = async () => {
        // ✅ Enhanced password validation to match backend requirements
        if (!password.trim()) {
            flagError(setPasswordError, 'Enter a password.');
            return;
        }

        // Length, upper and lowercase, number, symbol, and no characters the API rejects
        if (!isPasswordValid(password)) {
            setShowPasswordRules(true);
            flagError(setPasswordError, 'Choose a password that meets every requirement below.');
            return;
        }

        setLoading(true);
        try {
            console.log('Setting password for user type:', userType);
            console.log('Password validation passed, calling API...');

            if (!resetToken) {
                toast.error('Your code has expired. Request a new one.');
                goToEmailStep();
                setLoading(false);
                return;
            }

            const res = await addPassword(resetToken, password);

            if (res.success && !res.token) {
                toast.error("Couldn't sign you in. Try logging in with your new password.");
                setLoading(false);
                return;
            }

            if (res.success && res.token) {
                // Sign in first: loading the profile below needs the token
                await setAuthToken(res.token);
                setResetToken('');

                const user = await getUser(email, userType);
                console.log('User data retrieved:', user);

                // ✅ Ensure _id is accessible and stored properly
                if (user && user._id) {
                    // Convert ObjectId to string if needed
                    if (typeof user._id === 'object') {
                        user._id = user._id.toString();
                    }

                    // ✅ FIX: Don't override clientId with _id!
                    // The API already returns the correct clientId
                    // user.clientId should be the client/company ID, not the user's own ID
                    if (user.clientId && typeof user.clientId === 'object') {
                        user.clientId = user.clientId.toString();
                    }

                    // ✅ ADD userType to user object for tab navigation
                    user.userType = userType;

                    console.log('✅ User ID (_id):', user._id);
                    console.log('✅ Client ID (clientId):', user.clientId);
                    console.log('✅ User Type:', user.userType);
                    console.log('✅ These should be DIFFERENT values!');
                }

                // ✅ Clear any existing data before storing new data
                console.log('🧹 Clearing existing data before login...');
                try {
                    // Remove specific keys instead of clearing everything
                    await AsyncStorage.multiRemove(['user', 'userType', 'token', 'refreshToken', 'loginTimestamp']);
                    console.log('✅ Cleared existing auth data');
                } catch (clearError) {
                    console.warn('⚠️ Error clearing storage (non-critical):', clearError);
                    // Continue anyway - this is not critical
                }

                // PRODUCTION FIX: Add login timestamp for validation
                await AsyncStorage.setItem('loginTimestamp', Date.now().toString());

                // Store fresh user data in AsyncStorage
                const jsonUser = JSON.stringify(user);
                console.log('💾 Storing fresh user data:', jsonUser);
                await AsyncStorage.setItem('user', jsonUser);

                // Also store userType separately for reference
                await AsyncStorage.setItem('userType', userType);

                toast.success('Password saved');

                // Show navigating state
                setIsNavigating(true);

                // Trigger auth context to update
                await checkAuthStatus();

                // Notifications will be initialized automatically by AuthContext

                // Let the AuthContext and _layout handle navigation automatically
                // Don't manually navigate - the layout will detect auth change and redirect
                setLoading(false);
                setIsNavigating(false);
            } else {
                console.error('❌ Password setup failed:', res.error);
                toast.error(res.error || "Couldn't save your password. Try again.");
                setLoading(false);
            }
        } catch (error) {
            console.error('Password setup error:', error);
            toast.error("Couldn't save your password. Try again.");
            setLoading(false);
        }
    };

    const handleLogin = async () => {
        if (!password.trim()) {
            flagError(setPasswordError, 'Enter your password.');
            return;
        }

        if (password.length < 8) {
            flagError(setPasswordError, 'That password is too short. Passwords have at least 8 characters.');
            return;
        }

        setLoading(true);

        try {
            const result = await login(email, password);

            if (result.success && !result.token) {
                toast.error("Couldn't log in. Try again.");
                setLoading(false);
                return;
            }

            if (result.success && result.token) {
                // Sign in first: loading the profile below needs the token
                await setAuthToken(result.token);

                const user = await getUser(email, userType);
                console.log('User data retrieved:', user);

                // ✅ Ensure _id is accessible and stored properly
                if (user && user._id) {
                    // Convert ObjectId to string if needed
                    if (typeof user._id === 'object') {
                        user._id = user._id.toString();
                    }

                    // ✅ FIX: Don't override clientId with _id!
                    // The API already returns the correct clientId
                    // user.clientId should be the client/company ID, not the user's own ID
                    if (user.clientId && typeof user.clientId === 'object') {
                        user.clientId = user.clientId.toString();
                    }

                    // ✅ ADD userType to user object for tab navigation
                    user.userType = userType;

                    console.log('✅ User ID (_id):', user._id);
                    console.log('✅ Client ID (clientId):', user.clientId);
                    console.log('✅ User Type:', user.userType);
                    console.log('✅ These should be DIFFERENT values!');
                }

                // ✅ Clear any existing data before storing new data
                console.log('🧹 Clearing existing data before login...');
                try {
                    // Remove specific keys instead of clearing everything
                    await AsyncStorage.multiRemove(['user', 'userType', 'token', 'refreshToken', 'loginTimestamp']);
                    console.log('✅ Cleared existing auth data');
                } catch (clearError) {
                    console.warn('⚠️ Error clearing storage (non-critical):', clearError);
                    // Continue anyway - this is not critical
                }

                // PRODUCTION FIX: Add login timestamp for validation
                await AsyncStorage.setItem('loginTimestamp', Date.now().toString());

                // Store fresh user data in AsyncStorage
                const jsonUser = JSON.stringify(user);
                console.log('💾 Storing fresh user data:', jsonUser);
                await AsyncStorage.setItem("user", jsonUser);

                // Also store userType separately for reference
                await AsyncStorage.setItem('userType', userType);

                // Show navigating state
                setIsNavigating(true);

                // Trigger auth context to update
                await checkAuthStatus();

                // Notifications will be initialized automatically by AuthContext

                // Let the AuthContext and _layout handle navigation automatically
                // Don't manually navigate - the layout will detect auth change and redirect
                setLoading(false);
                setIsNavigating(false);
            } else {
                // A wrong password belongs next to the field; account problems stay in a toast
                const message = result.error || '';
                if (!message || /invalid credentials|invalid email or password/i.test(message)) {
                    flagError(setPasswordError, 'Incorrect password. Try again or reset it.');
                } else {
                    toast.error(message);
                }
                setLoading(false);
            }
        } catch (error) {
            console.error('Login error:', error);
            toast.error("Couldn't log in. Check your connection and try again.");
            setLoading(false);
        }
    };

    const handleForgetPassword = async () => {
        setSendingReset(true);
        try {
            console.log('\n🔐 FORGET PASSWORD FLOW STARTED');
            console.log('Email:', email);

            // First, find the user type
            console.log('Step 1: Finding user type...');
            const userTypeResult = await findUserType(email);

            console.log('User Type Result:', userTypeResult);

            if (!userTypeResult.success || !userTypeResult.userType) {
                console.log('❌ User not found');
                toast.error("No account found with this email.");
                return;
            }

            console.log('✅ User found with type:', userTypeResult.userType);
            setUserType(userTypeResult.userType);

            // The server emails a code; the current password keeps working until a new one is set
            const result = await forgetPassword(email);

            if (result.success) {
                // Go through the code + new password steps
                setIsVerified(false);
                setIsPasswordReset(true);
                setCurrentStep('otp');
                setPassword('');
                setOtp('');
                setPasswordError('');
                setOtpNotice('');
                setOtpError('');
            } else {
                console.log('❌ Failed to reset password');
                toast.error(result.error || "Couldn't reset your password. Try again.");
            }
        } catch (error) {
            console.error('❌ Forget password error:', error);
            toast.error("Couldn't reset your password. Try again.");
        } finally {
            setSendingReset(false);
        }
    };

    // Confirm before emailing a reset code
    const confirmForgetPassword = () => {
        if (Platform.OS === 'web') {
            handleForgetPassword();
            return;
        }
        Alert.alert(
            'Reset Password?',
            `A 6-digit code will be sent to ${email} so you can create a new password. Your current password keeps working until you do.`,
            [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Send Code', onPress: handleForgetPassword },
            ]
        );
    };

    const renderStep = () => {
        switch (currentStep) {
            case 'email':
                return (
                    <>
                        <AuthHeading title="Log In">
                            Track materials, labor, and payments across every site, or follow how your new home is being built.
                        </AuthHeading>
                        <CustomTextInput
                            label="Email"
                            placeholder="name@company.com"
                            value={email}
                            onChangeText={(text) => {
                                // Emails are stored lowercase and looked up exactly, so drop spaces and
                                // capitals that autofill or the keyboard add ("Name@..." would 404)
                                setEmail(text.replace(/\s/g, '').toLowerCase());
                                setEmailError('');
                            }}
                            error={emailError}
                            keyboardType="email-address"
                            autoCapitalize="none"
                            autoCorrect={false}
                            autoComplete="email"
                            textContentType="username"
                            returnKeyType="next"
                            onSubmitEditing={loading ? undefined : handleGenerateOTP}
                            onFocus={scrollToForm}
                        />
                        <AuthButton
                            title="Continue"
                            loadingTitle="Checking…"
                            loading={loading}
                            onPress={handleGenerateOTP}
                        />
                    </>
                );

            case 'otp':
                return (
                    <>
                        <AuthHeading title="Check Your Email">
                            {isPasswordReset
                                ? 'To reset your password, enter the 6-digit code sent to '
                                : 'Enter the 6-digit code sent to '}
                            <AuthEmphasis>{email}</AuthEmphasis>.
                        </AuthHeading>
                        <CustomTextInput
                            label="Verification Code"
                            value={otp}
                            onChangeText={(text) => {
                                setOtp(text.replace(/\D/g, ''));
                                setOtpError('');
                            }}
                            error={otpError}
                            hint={otpNotice}
                            keyboardType="number-pad"
                            maxLength={6}
                            autoComplete={Platform.OS === 'android' ? 'email-otp' : 'one-time-code'}
                            textContentType="oneTimeCode"
                            autoFocus
                            returnKeyType="done"
                            onSubmitEditing={loading ? undefined : handleVerifyOTP}
                            inputStyle={styles.codeInput}
                            onFocus={scrollToForm}
                        />
                        <AuthButton
                            title="Verify"
                            loadingTitle="Verifying…"
                            loading={loading}
                            onPress={handleVerifyOTP}
                        />
                        <View style={styles.secondaryActions}>
                            <AuthButton
                                variant="plain"
                                title="Resend Code"
                                loadingTitle="Sending…"
                                loading={resending}
                                onPress={handleResendOTP}
                            />
                            <AuthButton variant="plain" title="Change Email" onPress={goToEmailStep} />
                        </View>
                    </>
                );

            case 'password':
                return (
                    <>
                        <AuthHeading
                            title={isVerified ? 'Enter Password' : isPasswordReset ? 'Create New Password' : 'Create Password'}
                        >
                            {isVerified
                                ? 'Logging in as '
                                : isPasswordReset
                                    ? 'Choose a new password for '
                                    : 'Set a password for '}
                            <AuthEmphasis>{email}</AuthEmphasis>
                            {isVerified || isPasswordReset ? '.' : ' to finish setting up your account.'}
                        </AuthHeading>

                        <CustomTextInput
                            label="Password"
                            value={password}
                            onChangeText={(text) => {
                                setPassword(text);
                                setPasswordError('');
                            }}
                            error={passwordError}
                            isPassword={true}
                            showPasswordToggle={true}
                            autoCapitalize="none"
                            autoCorrect={false}
                            autoComplete={isVerified ? 'current-password' : 'new-password'}
                            textContentType={isVerified ? 'password' : 'newPassword'}
                            passwordRules={isVerified ? undefined : IOS_PASSWORD_RULES}
                            autoFocus
                            returnKeyType="go"
                            onSubmitEditing={loading ? undefined : (isVerified ? handleLogin : handleSetPassword)}
                            onFocus={scrollToForm}
                        />

                        {/* Existing accounts can reset; new passwords get live requirements */}
                        {isVerified ? (
                            <AuthButton
                                variant="plain"
                                title="Forgot Password?"
                                loadingTitle="Sending code…"
                                loading={sendingReset}
                                disabled={loading}
                                onPress={confirmForgetPassword}
                                style={styles.forgotPassword}
                            />
                        ) : (
                            <PasswordChecklist password={password} showErrors={showPasswordRules} />
                        )}

                        <AuthButton
                            title={isVerified ? 'Log In' : 'Set Password'}
                            loadingTitle={isVerified ? 'Logging in…' : 'Saving…'}
                            loading={loading}
                            disabled={sendingReset}
                            onPress={!isVerified ? handleSetPassword : handleLogin}
                        />
                        <AuthButton variant="plain" title="Change Email" onPress={goToEmailStep} />
                    </>
                );
        }
    };

    return (
        <View style={styles.screen}>
            <StatusBar style="dark" />
            <BlueprintBackdrop />
            <SafeAreaView style={styles.safeArea}>
                <KeyboardAvoidingView
                    behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                    style={styles.keyboardAvoidingView}
                >
                    <ScrollView
                        ref={scrollViewRef}
                        contentContainerStyle={styles.scrollContent}
                        keyboardShouldPersistTaps="handled"
                        showsVerticalScrollIndicator={false}
                    >
                        <View style={styles.content}>
                            <BrandMark />
                            {currentStep === 'email' && <LanguagePicker style={styles.language} />}
                            {/* Each step fades in; forward steps also slide from the trailing side */}
                            <Animated.View
                                key={currentStep}
                                entering={currentStep === 'email' ? FadeIn.duration(200) : FadeInRight.duration(240)}
                                style={styles.form}
                            >
                                {renderStep()}
                            </Animated.View>
                        </View>

                        {/* Registration Links */}
                        {currentStep === 'email' && (
                            <View style={styles.footerGroup}>
                                <View style={styles.footer}>
                                    <Text style={styles.footerText}>New staff member?</Text>
                                    <AuthButton
                                        variant="plain"
                                        title="Create Account"
                                        onPress={() => {
                                            console.log('Register button pressed');
                                            router.push('/register');
                                        }}
                                        style={styles.footerLink}
                                    />
                                </View>
                                {/* Shops selling construction material (Xsite-Vendor-Plan step 5) */}
                                {VENDOR_MODULE && <View style={styles.footerRow}>
                                    <Text style={styles.footerText}>Sell construction material?</Text>
                                    <AuthButton
                                        variant="plain"
                                        title="Register as Vendor"
                                        onPress={() => router.push('/vendor-register' as any)}
                                        style={styles.footerLink}
                                    />
                                </View>}
                            </View>
                        )}
                    </ScrollView>
                </KeyboardAvoidingView>
            </SafeAreaView>

            {/* Navigating Overlay */}
            {isNavigating && (
                <View
                    style={styles.navigatingOverlay}
                    accessible
                    accessibilityViewIsModal
                    accessibilityRole="progressbar"
                    accessibilityLabel={tr("Logging in")}
                >
                    <ActivityIndicator size="large" color={Colors.primaryText} />
                    <Text style={styles.navigatingText}>Logging in…</Text>
                </View>
            )}
        </View>
    );
}

const styles = themed(() => (StyleSheet.create({
    screen: {
        flex: 1,
        backgroundColor: Colors.background,
    },
    safeArea: {
        flex: 1,
    },
    keyboardAvoidingView: {
        flex: 1,
    },
    scrollContent: {
        flexGrow: 1,
        justifyContent: 'space-between',
        paddingHorizontal: AUTH_GUTTER,
        paddingTop: 16,
        paddingBottom: 12,
    },
    content: {
        width: '100%',
        maxWidth: AUTH_FORM_MAX_WIDTH,
        alignSelf: 'center',
    },
    language: {
        marginTop: 24,
    },
    form: {
        gap: 20,
        marginTop: 42,
    },
    codeInput: {
        fontSize: 22,
        fontWeight: '600',
        letterSpacing: 6,
        fontVariant: ['tabular-nums'],
    },
    secondaryActions: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        marginTop: -8,
    },
    forgotPassword: {
        alignSelf: 'flex-end',
        marginTop: -12,
        marginRight: -12,
    },
    footerGroup: {
        width: '100%',
        maxWidth: AUTH_FORM_MAX_WIDTH,
        alignSelf: 'center',
    },
    footerRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        alignItems: 'center',
    },
    footer: {
        width: '100%',
        maxWidth: AUTH_FORM_MAX_WIDTH,
        alignSelf: 'center',
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        alignItems: 'center',
        marginTop: 32,
        paddingTop: 8,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: Colors.border,
    },
    footerText: {
        fontSize: 15,
        color: Colors.textSecondary,
    },
    footerLink: {
        paddingHorizontal: 8,
    },
    navigatingOverlay: {
        ...StyleSheet.absoluteFill,
        backgroundColor: `${Colors.background}F0`,
        justifyContent: 'center',
        alignItems: 'center',
        gap: 16,
        zIndex: 1000,
    },
    navigatingText: {
        fontSize: 17,
        fontWeight: '600',
        color: Colors.textPrimary,
    },
})));
