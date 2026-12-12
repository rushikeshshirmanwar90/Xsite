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
import CustomTextInput from '@/components/common/CustomTextInput';
import {
    DEFAULT_DELIVERY_RADIUS_KM,
    DELIVERY_RADIUS_OPTIONS,
    GSTIN_FORMAT,
    INDIAN_STATES,
    VENDOR_CATEGORIES,
} from '@/constants/vendor';
import { Colors, Radius, themed } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { addPassword, confirmMail, getUser, sendOtp, verifyOtp } from '@/functions/login';
import { getShopLocation, mapsLink, registerVendor, type ShopLocation, type VendorField } from '@/functions/vendor';
import { setAuthToken } from '@/utils/axiosConfig';
import { enableDeviceLocationServices, openLocationSettings } from '@/utils/locationPhoto';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    BackHandler,
    FlatList,
    KeyboardAvoidingView,
    Linking,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import Animated, { FadeIn, FadeInLeft, FadeInRight } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { toast } from 'sonner-native';

// Shop owner (vendor) sign-up: Xsite-Vendor-Plan.md step 5.
// Three short form pages, then the same email code and password steps as log in.
// The shop is created after the third page; the email code proves the owner's
// email, and saving the password signs them in.

type Step = 'shop' | 'location' | 'sell' | 'otp' | 'password';
const FORM_STEPS: Step[] = ['shop', 'location', 'sell'];

type Errors = Partial<Record<VendorField | 'otp' | 'password', string>>;

// Which page each server-side field lives on, to jump back to it on an error
const FIELD_STEP: Partial<Record<VendorField, Step>> = {
    shopName: 'shop',
    ownerName: 'shop',
    phone: 'shop',
    email: 'shop',
    'address.line': 'location',
    'address.city': 'location',
    'address.state': 'location',
    'address.pincode': 'location',
    location: 'location',
    deliveryRadiusKm: 'location',
    categories: 'sell',
    gstin: 'sell',
};

// The TextInput ref type in these typings has no focus(); the instance does
const focusField = (ref: React.RefObject<TextInput | null>) =>
    (ref.current as unknown as { focus?: () => void } | null)?.focus?.();

const cleanPhone = (value: string) => value.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '').slice(0, 10);

export default function VendorRegisterScreen() {
    const router = useRouter();
    const { checkAuthStatus } = useAuth();
    const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

    const [step, setStep] = useState<Step>('shop');
    const [goingBack, setGoingBack] = useState(false);
    const [errors, setErrors] = useState<Errors>({});

    // Page 1: the shop
    const [shopName, setShopName] = useState('');
    const [ownerName, setOwnerName] = useState('');
    const [phone, setPhone] = useState('');
    const [email, setEmail] = useState('');
    const ownerRef = useRef<TextInput>(null);
    const phoneRef = useRef<TextInput>(null);
    const emailRef = useRef<TextInput>(null);

    // Page 2: where it is
    const [location, setLocation] = useState<ShopLocation | null>(null);
    const [locating, setLocating] = useState(false);
    const [locationProblem, setLocationProblem] = useState<'denied' | 'blocked' | 'off' | 'unavailable' | null>(null);
    const [addressLine, setAddressLine] = useState('');
    const [city, setCity] = useState('');
    const [stateName, setStateName] = useState('');
    const [pincode, setPincode] = useState('');
    const [radiusKm, setRadiusKm] = useState<number>(DEFAULT_DELIVERY_RADIUS_KM);
    const [statePickerOpen, setStatePickerOpen] = useState(false);
    const cityRef = useRef<TextInput>(null);
    const pincodeRef = useRef<TextInput>(null);

    // Page 3: what it sells
    const [categories, setCategories] = useState<string[]>([]);
    const [gstin, setGstin] = useState('');

    // Email code and password
    const [otp, setOtp] = useState('');
    const [otpNotice, setOtpNotice] = useState('');
    const [resetToken, setResetToken] = useState('');
    const [password, setPassword] = useState('');
    const [showPasswordRules, setShowPasswordRules] = useState(false);

    const [loading, setLoading] = useState(false);
    const [resending, setResending] = useState(false);
    const [isNavigating, setIsNavigating] = useState(false);

    const formIndex = FORM_STEPS.indexOf(step);

    const go = (next: Step, back = false) => {
        setGoingBack(back);
        setStep(next);
        requestAnimationFrame(() => scrollRef.current?.scrollTo({ y: 0, animated: false }));
    };

    const goBack = () => {
        if (step === 'location') return go('shop', true);
        if (step === 'sell') return go('location', true);
        if (step === 'otp' || step === 'password') {
            // The shop already exists: finishing later is done from Log In with the same email
            router.replace('/login');
            return;
        }
        if (router.canGoBack()) router.back();
        else router.replace('/login');
    };

    // Android's back button steps back through the pages instead of leaving
    useEffect(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            goBack();
            return true;
        });
        return () => sub.remove();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step]);

    const setFieldError = (field: keyof Errors, message: string) => {
        setErrors((prev) => ({ ...prev, [field]: message }));
        signalError(message);
    };
    const clearError = (field: keyof Errors) => setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));

    // ── Page 1 ───────────────────────────────────────────────────────────────
    const submitShop = async () => {
        const next: Errors = {};
        if (shopName.trim().length < 2) next.shopName = 'Enter your shop name.';
        if (ownerName.trim().length < 2) next.ownerName = "Enter the owner's name.";
        if (!/^\d{10}$/.test(phone)) next.phone = 'Enter a 10-digit mobile number.';
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) next.email = 'Enter a valid email address, like name@shop.com.';
        if (Object.keys(next).length) {
            setErrors(next);
            signalError(Object.values(next)[0]!);
            return;
        }

        // Catch an email that already has an account before the rest of the form
        setLoading(true);
        try {
            const check = await confirmMail(email);
            if (check.isUser) {
                setFieldError('email', 'This email already has an Xsite account. Log in with it instead, or use another email.');
                return;
            }
            go('location');
        } finally {
            setLoading(false);
        }
    };

    // ── Page 2 ───────────────────────────────────────────────────────────────
    const locateShop = async () => {
        setLocating(true);
        setLocationProblem(null);
        clearError('location');
        try {
            const result = await getShopLocation();
            if (!result.location) {
                if (result.reason === 'permission_denied') setLocationProblem(result.canAskAgain === false ? 'blocked' : 'denied');
                else if (result.reason === 'services_disabled') setLocationProblem('off');
                else setLocationProblem('unavailable');
                signalError("Couldn't get your location");
                return;
            }
            const found = result.location;
            setLocation(found);
            // Fill in only what the owner hasn't typed
            if (!addressLine.trim() && found.line) setAddressLine(found.line);
            if (!city.trim() && found.city) setCity(found.city);
            if (!stateName && found.state) setStateName(found.state);
            if (!pincode && found.pincode && /^\d{6}$/.test(found.pincode)) setPincode(found.pincode);
            signalSuccess('Shop location set');
        } finally {
            setLocating(false);
        }
    };

    const fixLocationProblem = async () => {
        if (locationProblem === 'off') {
            const on = await enableDeviceLocationServices();
            if (on) locateShop();
            return;
        }
        if (locationProblem === 'blocked') {
            await openLocationSettings();
            return;
        }
        locateShop();
    };

    const submitLocation = () => {
        const next: Errors = {};
        if (!location) next.location = "Set your shop's location. Builders find shops by distance from their site.";
        if (!addressLine.trim()) next['address.line'] = 'Enter the shop address.';
        if (!city.trim()) next['address.city'] = 'Enter the city.';
        if (!stateName) next['address.state'] = 'Choose the state.';
        if (!/^[1-9]\d{5}$/.test(pincode)) next['address.pincode'] = 'Enter the 6-digit pin code.';
        if (Object.keys(next).length) {
            setErrors(next);
            signalError(Object.values(next)[0]!);
            return;
        }
        go('sell');
    };

    // ── Page 3: create the shop ──────────────────────────────────────────────
    const toggleCategory = (category: string) => {
        clearError('categories');
        setCategories((prev) => (prev.includes(category) ? prev.filter((c) => c !== category) : [...prev, category]));
    };

    const createShop = async () => {
        const cleanGstin = gstin.trim().toUpperCase();
        const next: Errors = {};
        if (categories.length === 0) next.categories = 'Choose at least one thing you sell.';
        if (cleanGstin && !GSTIN_FORMAT.test(cleanGstin)) {
            next.gstin = 'A GSTIN has 15 characters, like 27ABCDE1234F1Z5. Check it, or leave it empty for now.';
        }
        if (Object.keys(next).length) {
            setErrors(next);
            signalError(Object.values(next)[0]!);
            return;
        }
        if (!location) {
            go('location', true);
            return;
        }

        setLoading(true);
        try {
            const result = await registerVendor({
                shopName: shopName.trim(),
                ownerName: ownerName.trim(),
                phone,
                email,
                ...(cleanGstin ? { gstin: cleanGstin } : {}),
                address: { line: addressLine.trim(), city: city.trim(), state: stateName, pincode },
                location: { latitude: location.latitude, longitude: location.longitude },
                categories,
                deliveryRadiusKm: radiusKm,
            });

            if (!result.success) {
                if (result.field) {
                    setErrors({ [result.field]: result.error });
                    signalError(result.error);
                    const target = FIELD_STEP[result.field] ?? step;
                    if (target !== step) go(target, true);
                } else {
                    toast.error(result.error);
                }
                return;
            }

            // The shop exists now; prove the email with a code
            const sent = await sendOtp(email);
            if (!sent.success) {
                toast.error(sent.error || "Your shop is saved, but the code didn't send. Tap Resend Code.");
            }
            signalSuccess('Shop saved');
            go('otp');
        } finally {
            setLoading(false);
        }
    };

    // ── Email code ───────────────────────────────────────────────────────────
    const resendCode = async () => {
        setResending(true);
        try {
            const sent = await sendOtp(email);
            if (sent.success) {
                setOtp('');
                clearError('otp');
                setOtpNotice('New code sent. Earlier codes no longer work.');
                signalSuccess('New code sent');
            } else {
                toast.error(sent.error || "Couldn't send the code. Try again.");
            }
        } finally {
            setResending(false);
        }
    };

    const submitCode = async () => {
        if (otp.length !== 6) {
            setFieldError('otp', 'Enter the 6-digit code from the email.');
            return;
        }
        setLoading(true);
        try {
            const result = await verifyOtp(email, otp);
            if (result.success && result.resetToken) {
                setResetToken(result.resetToken);
                setOtpNotice('');
                signalSuccess();
                go('password');
            } else {
                setFieldError('otp', result.error || "That code doesn't match. Check the latest email or resend the code.");
            }
        } finally {
            setLoading(false);
        }
    };

    // ── Password: saving it signs the owner in ───────────────────────────────
    const submitPassword = async () => {
        if (!isPasswordValid(password)) {
            setShowPasswordRules(true);
            setFieldError('password', 'Choose a password that meets every requirement below.');
            return;
        }
        if (!resetToken) {
            toast.error('Your code has expired. Request a new one.');
            go('otp', true);
            return;
        }

        setLoading(true);
        try {
            const res = await addPassword(resetToken, password);
            if (!res.success || !res.token) {
                toast.error(res.error || "Couldn't save your password. Try again.");
                return;
            }
            await setAuthToken(res.token);
            setResetToken('');

            const user = await getUser(email, 'vendor');
            if (!user) {
                toast.error('Password saved. Log in with your email to open your shop.');
                router.replace('/login');
                return;
            }
            user.userType = 'vendor';

            await AsyncStorage.multiRemove(['user', 'userType', 'token', 'refreshToken', 'loginTimestamp']).catch(() => {});
            await setAuthToken(res.token);
            await AsyncStorage.setItem('loginTimestamp', Date.now().toString());
            await AsyncStorage.setItem('user', JSON.stringify(user));
            await AsyncStorage.setItem('userType', 'vendor');

            toast.success(user.status === 'active' ? 'Your shop is live' : 'Shop account ready');
            setIsNavigating(true);
            // The navigator sends signed-in vendors to their own tabs
            await checkAuthStatus();
        } catch (error) {
            console.error('Vendor password setup error:', error);
            toast.error("Couldn't save your password. Try again.");
        } finally {
            setLoading(false);
            setIsNavigating(false);
        }
    };

    // ── Pages ────────────────────────────────────────────────────────────────
    const renderShop = () => (
        <>
            <AuthHeading title="Your Shop">
                Builders near you will find your shop, see what you sell and send you orders.
            </AuthHeading>
            <CustomTextInput
                label="Shop name"
                placeholder="Shree Cement Traders"
                value={shopName}
                onChangeText={(t) => {
                    setShopName(t);
                    clearError('shopName');
                }}
                error={errors.shopName}
                autoCapitalize="words"
                autoComplete="organization"
                textContentType="organizationName"
                returnKeyType="next"
                onSubmitEditing={() => focusField(ownerRef)}
                maxLength={120}
            />
            <CustomTextInput
                ref={ownerRef}
                label="Owner's name"
                placeholder="Ravi Patil"
                value={ownerName}
                onChangeText={(t) => {
                    setOwnerName(t);
                    clearError('ownerName');
                }}
                error={errors.ownerName}
                autoCapitalize="words"
                autoComplete="name"
                textContentType="name"
                returnKeyType="next"
                onSubmitEditing={() => focusField(phoneRef)}
                maxLength={120}
            />
            <CustomTextInput
                ref={phoneRef}
                label="Mobile number"
                placeholder="98765 43210"
                hint="Builders call this number about orders."
                value={phone}
                onChangeText={(t) => {
                    setPhone(cleanPhone(t));
                    clearError('phone');
                }}
                error={errors.phone}
                keyboardType="phone-pad"
                autoComplete="tel"
                textContentType="telephoneNumber"
                returnKeyType="next"
                onSubmitEditing={() => focusField(emailRef)}
            />
            <CustomTextInput
                ref={emailRef}
                label="Email"
                placeholder="name@shop.com"
                hint="You'll log in with this email. We'll send it a code."
                value={email}
                onChangeText={(t) => {
                    setEmail(t.replace(/\s/g, '').toLowerCase());
                    clearError('email');
                }}
                error={errors.email}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="username"
                returnKeyType="go"
                onSubmitEditing={loading ? undefined : submitShop}
            />
            <AuthButton title="Continue" loadingTitle="Checking…" loading={loading} onPress={submitShop} />
        </>
    );

    const locationMessage = {
        denied: 'Location permission was turned down. Allow it so builders can find your shop.',
        blocked: 'Location is turned off for Xsite. Turn it on in Settings, then come back.',
        off: "Your phone's location is off. Turn it on to set your shop's location.",
        unavailable: "Couldn't get a location fix. Step outside or near a window and try again.",
    } as const;

    const renderLocation = () => (
        <>
            <AuthHeading title="Where Is Your Shop?">
                Builders see shops that deliver to their site. Stand inside your shop and set its location.
            </AuthHeading>

            {/* Map location */}
            {location ? (
                <View style={styles.locationCard} accessible accessibilityLabel={`Shop location: ${location.label || 'set'}`}>
                    <View style={styles.locationIcon}>
                        <Ionicons name="location" size={20} color={Colors.onPrimary} />
                    </View>
                    <View style={styles.locationText}>
                        <Text style={styles.locationTitle}>Shop location set</Text>
                        {!!location.label && (
                            <Text style={styles.locationLabel} numberOfLines={2}>
                                {location.label}
                            </Text>
                        )}
                        <Text style={styles.locationCoords}>
                            {location.latitude.toFixed(5)}, {location.longitude.toFixed(5)}
                        </Text>
                        <View style={styles.locationActions}>
                            <Pressable
                                onPress={() => Linking.openURL(mapsLink(location.latitude, location.longitude)).catch(() => {})}
                                hitSlop={8}
                                accessibilityRole="link"
                                accessibilityLabel="Check the pin on the map"
                            >
                                <Text style={styles.locationLink}>Check on map</Text>
                            </Pressable>
                            <Pressable onPress={locateShop} hitSlop={8} accessibilityRole="button" disabled={locating}>
                                <Text style={styles.locationLink}>{locating ? 'Locating…' : 'Set again'}</Text>
                            </Pressable>
                        </View>
                    </View>
                </View>
            ) : (
                <View style={styles.locateBox}>
                    <AuthButton
                        variant="tinted"
                        title={
                            locationProblem === 'blocked'
                                ? 'Open Settings'
                                : locationProblem === 'off'
                                  ? 'Turn On Location'
                                  : locationProblem
                                    ? 'Try Again'
                                    : "Use My Shop's Location"
                        }
                        loadingTitle="Finding you…"
                        loading={locating}
                        onPress={locationProblem ? fixLocationProblem : locateShop}
                    />
                    {(locationProblem || errors.location) && (
                        <Text style={styles.errorText} accessibilityLiveRegion="polite">
                            {locationProblem ? locationMessage[locationProblem] : errors.location}
                        </Text>
                    )}
                    {locationProblem === 'blocked' && (
                        <AuthButton variant="plain" title="Try Again" onPress={locateShop} />
                    )}
                </View>
            )}

            <CustomTextInput
                label="Shop address"
                placeholder="Plot 12, MIDC Road"
                value={addressLine}
                onChangeText={(t) => {
                    setAddressLine(t);
                    clearError('address.line');
                }}
                error={errors['address.line']}
                autoComplete="street-address"
                textContentType="fullStreetAddress"
                returnKeyType="next"
                onSubmitEditing={() => focusField(cityRef)}
                maxLength={300}
            />
            <View style={styles.row}>
                <View style={styles.rowItem}>
                    <CustomTextInput
                        ref={cityRef}
                        label="City"
                        placeholder="Nanded"
                        value={city}
                        onChangeText={(t) => {
                            setCity(t);
                            clearError('address.city');
                        }}
                        error={errors['address.city']}
                        autoCapitalize="words"
                        textContentType="addressCity"
                        returnKeyType="next"
                        onSubmitEditing={() => focusField(pincodeRef)}
                        maxLength={80}
                    />
                </View>
                <View style={styles.pinItem}>
                    <CustomTextInput
                        ref={pincodeRef}
                        label="Pin code"
                        placeholder="431603"
                        value={pincode}
                        onChangeText={(t) => {
                            setPincode(t.replace(/\D/g, '').slice(0, 6));
                            clearError('address.pincode');
                        }}
                        error={errors['address.pincode']}
                        keyboardType="number-pad"
                        textContentType="postalCode"
                        autoComplete="postal-code"
                        maxLength={6}
                    />
                </View>
            </View>

            {/* State: picked from the list so it always matches the GSTIN check */}
            <View>
                <Text style={styles.fieldLabel}>State</Text>
                <Pressable
                    onPress={() => setStatePickerOpen(true)}
                    style={({ pressed }) => [styles.selectField, !!errors['address.state'] && styles.selectFieldError, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={stateName ? `State: ${stateName}. Change` : 'Choose state'}
                >
                    <Text style={[styles.selectText, !stateName && styles.selectPlaceholder]}>{stateName || 'Choose state'}</Text>
                    <Ionicons name="chevron-down" size={18} color={Colors.textSecondary} />
                </Pressable>
                {!!errors['address.state'] && <Text style={styles.errorText}>{errors['address.state']}</Text>}
            </View>

            {/* Delivery radius */}
            <View>
                <Text style={styles.fieldLabel}>How far do you deliver?</Text>
                <View style={styles.chips} accessibilityRole="radiogroup">
                    {DELIVERY_RADIUS_OPTIONS.map((km) => {
                        const selected = radiusKm === km;
                        return (
                            <Pressable
                                key={km}
                                onPress={() => setRadiusKm(km)}
                                style={({ pressed }) => [styles.chip, selected && styles.chipSelected, pressed && styles.pressed]}
                                accessibilityRole="radio"
                                accessibilityState={{ checked: selected }}
                                accessibilityLabel={`${km} kilometres`}
                            >
                                <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{km} km</Text>
                            </Pressable>
                        );
                    })}
                </View>
                <Text style={styles.helpText}>You can change this later in your profile.</Text>
            </View>

            <AuthButton title="Continue" onPress={submitLocation} />
        </>
    );

    const renderSell = () => (
        <>
            <AuthHeading title="What Do You Sell?">
                Choose everything you stock. Builders search by these.
            </AuthHeading>

            <View>
                <View style={styles.chips}>
                    {VENDOR_CATEGORIES.map((category) => {
                        const selected = categories.includes(category);
                        return (
                            <Pressable
                                key={category}
                                onPress={() => toggleCategory(category)}
                                style={({ pressed }) => [styles.chip, selected && styles.chipSelected, pressed && styles.pressed]}
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked: selected }}
                            >
                                {selected && <Ionicons name="checkmark" size={16} color={Colors.onPrimary} />}
                                <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{category}</Text>
                            </Pressable>
                        );
                    })}
                </View>
                {!!errors.categories && <Text style={styles.errorText}>{errors.categories}</Text>}
            </View>

            <CustomTextInput
                label="GSTIN (optional)"
                placeholder="27ABCDE1234F1Z5"
                hint="You can add it later. Your shop goes live for builders once a valid GSTIN is added."
                value={gstin}
                onChangeText={(t) => {
                    setGstin(t.replace(/\s/g, '').toUpperCase().slice(0, 15));
                    clearError('gstin');
                }}
                error={errors.gstin}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={15}
                returnKeyType="done"
                inputStyle={styles.gstinInput}
            />

            <AuthButton title="Create Shop Account" loadingTitle="Creating your shop…" loading={loading} onPress={createShop} />
        </>
    );

    const renderOtp = () => (
        <>
            <AuthHeading title="Check Your Email">
                Your shop is saved. Enter the 6-digit code sent to <AuthEmphasis>{email}</AuthEmphasis>.
            </AuthHeading>
            <CustomTextInput
                label="Verification Code"
                value={otp}
                onChangeText={(t) => {
                    setOtp(t.replace(/\D/g, '').slice(0, 6));
                    clearError('otp');
                }}
                error={errors.otp}
                hint={otpNotice}
                keyboardType="number-pad"
                maxLength={6}
                autoComplete={Platform.OS === 'android' ? 'email-otp' : 'one-time-code'}
                textContentType="oneTimeCode"
                autoFocus
                returnKeyType="done"
                onSubmitEditing={loading ? undefined : submitCode}
                inputStyle={styles.codeInput}
            />
            <AuthButton title="Verify" loadingTitle="Verifying…" loading={loading} onPress={submitCode} />
            <AuthButton variant="plain" title="Resend Code" loadingTitle="Sending…" loading={resending} onPress={resendCode} />
        </>
    );

    const renderPassword = () => (
        <>
            <AuthHeading title="Create Password">
                Set a password for <AuthEmphasis>{email}</AuthEmphasis> to open your shop.
            </AuthHeading>
            <CustomTextInput
                label="Password"
                value={password}
                onChangeText={(t) => {
                    setPassword(t);
                    clearError('password');
                }}
                error={errors.password}
                isPassword
                showPasswordToggle
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="new-password"
                textContentType="newPassword"
                passwordRules={IOS_PASSWORD_RULES}
                autoFocus
                returnKeyType="go"
                onSubmitEditing={loading ? undefined : submitPassword}
            />
            <PasswordChecklist password={password} showErrors={showPasswordRules} />
            <AuthButton title="Set Password" loadingTitle="Saving…" loading={loading} onPress={submitPassword} />
        </>
    );

    const renderStep = () => {
        switch (step) {
            case 'shop':
                return renderShop();
            case 'location':
                return renderLocation();
            case 'sell':
                return renderSell();
            case 'otp':
                return renderOtp();
            case 'password':
                return renderPassword();
        }
    };

    return (
        <View style={styles.screen}>
            <StatusBar style="dark" />
            <BlueprintBackdrop />
            <SafeAreaView style={styles.safeArea}>
                <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.flex}>
                    <ScrollView
                        ref={scrollRef}
                        contentContainerStyle={styles.scrollContent}
                        keyboardShouldPersistTaps="handled"
                        showsVerticalScrollIndicator={false}
                    >
                        <View style={styles.content}>
                            <View style={styles.topBar}>
                                <Pressable
                                    onPress={goBack}
                                    hitSlop={8}
                                    style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
                                    accessibilityRole="button"
                                    accessibilityLabel={step === 'shop' ? 'Back to log in' : 'Back'}
                                >
                                    <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
                                </Pressable>
                                <BrandMark />
                            </View>

                            {formIndex >= 0 && (
                                <View style={styles.progress} accessible accessibilityLabel={`Step ${formIndex + 1} of 3`}>
                                    <Text style={styles.progressText}>Step {formIndex + 1} of 3</Text>
                                    <View style={styles.progressTrack}>
                                        {FORM_STEPS.map((s, i) => (
                                            <View key={s} style={[styles.progressSegment, i <= formIndex && styles.progressSegmentDone]} />
                                        ))}
                                    </View>
                                </View>
                            )}

                            <Animated.View
                                key={step}
                                entering={goingBack ? FadeInLeft.duration(220) : step === 'shop' ? FadeIn.duration(200) : FadeInRight.duration(240)}
                                style={styles.form}
                            >
                                {renderStep()}
                            </Animated.View>
                        </View>

                        {step === 'shop' && (
                            <View style={styles.footer}>
                                <Text style={styles.footerText}>Already registered?</Text>
                                <AuthButton variant="plain" title="Log In" onPress={() => router.replace('/login')} style={styles.footerLink} />
                            </View>
                        )}
                    </ScrollView>
                </KeyboardAvoidingView>
            </SafeAreaView>

            <StatePicker
                visible={statePickerOpen}
                selected={stateName}
                onClose={() => setStatePickerOpen(false)}
                onSelect={(s) => {
                    setStateName(s);
                    clearError('address.state');
                    setStatePickerOpen(false);
                }}
            />

            {isNavigating && (
                <View style={styles.navigatingOverlay} accessible accessibilityViewIsModal accessibilityRole="progressbar" accessibilityLabel="Opening your shop">
                    <ActivityIndicator size="large" color={Colors.primaryText} />
                    <Text style={styles.navigatingText}>Opening your shop…</Text>
                </View>
            )}
        </View>
    );
}

// Full-screen list of states with search; the API only accepts these names
function StatePicker({
    visible,
    selected,
    onClose,
    onSelect,
}: {
    visible: boolean;
    selected: string;
    onClose: () => void;
    onSelect: (state: string) => void;
}) {
    const [query, setQuery] = useState('');
    const states = useMemo(() => {
        const q = query.trim().toLowerCase();
        return q ? INDIAN_STATES.filter((s) => s.toLowerCase().includes(q)) : [...INDIAN_STATES];
    }, [query]);

    return (
        <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
            <SafeAreaView style={styles.pickerScreen} edges={['top', 'bottom']}>
                <View style={styles.pickerHeader}>
                    <Text style={styles.pickerTitle} accessibilityRole="header">Choose State</Text>
                    <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" style={styles.pickerClose}>
                        <Text style={styles.pickerCloseText}>Cancel</Text>
                    </Pressable>
                </View>
                <View style={styles.pickerSearch}>
                    <Ionicons name="search" size={18} color={Colors.textSecondary} />
                    <TextInput
                        value={query}
                        onChangeText={setQuery}
                        placeholder="Search states"
                        placeholderTextColor={Colors.textSecondary}
                        style={styles.pickerSearchInput}
                        autoCorrect={false}
                        accessibilityLabel="Search states"
                    />
                </View>
                <FlatList
                    data={states}
                    keyExtractor={(s) => s}
                    keyboardShouldPersistTaps="handled"
                    ItemSeparatorComponent={() => <View style={styles.pickerSeparator} />}
                    renderItem={({ item }) => {
                        const isSelected = item === selected;
                        return (
                            <Pressable
                                onPress={() => onSelect(item)}
                                style={({ pressed }) => [styles.pickerRow, pressed && styles.pickerRowPressed]}
                                accessibilityRole="button"
                                accessibilityState={{ selected: isSelected }}
                            >
                                <Text style={[styles.pickerRowText, isSelected && styles.pickerRowTextSelected]}>{item}</Text>
                                {isSelected && <Ionicons name="checkmark" size={20} color={Colors.primaryText} />}
                            </Pressable>
                        );
                    }}
                    ListEmptyComponent={<Text style={styles.pickerEmpty}>No state matches “{query.trim()}”.</Text>}
                />
            </SafeAreaView>
        </Modal>
    );
}

const styles = themed(() =>
    StyleSheet.create({
        screen: { flex: 1, backgroundColor: Colors.background },
        safeArea: { flex: 1 },
        flex: { flex: 1 },
        scrollContent: {
            flexGrow: 1,
            justifyContent: 'space-between',
            paddingHorizontal: AUTH_GUTTER,
            paddingTop: 8,
            paddingBottom: 12,
        },
        content: { width: '100%', maxWidth: AUTH_FORM_MAX_WIDTH, alignSelf: 'center' },
        topBar: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: -10 },
        backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
        pressed: { opacity: 0.7 },

        progress: { marginTop: 24, gap: 8 },
        progressText: { fontSize: 13, fontWeight: '600', color: Colors.textSecondary },
        progressTrack: { flexDirection: 'row', gap: 6 },
        progressSegment: { flex: 1, height: 4, borderRadius: 2, backgroundColor: Colors.border },
        progressSegmentDone: { backgroundColor: Colors.primary },

        form: { gap: 20, marginTop: 24 },
        row: { flexDirection: 'row', gap: 12 },
        rowItem: { flex: 1 },
        pinItem: { width: 132 },

        fieldLabel: { fontSize: 15, fontWeight: '600', color: Colors.textPrimary, marginBottom: 8 },
        helpText: { fontSize: 13, color: Colors.textSecondary, marginTop: 8 },
        errorText: { fontSize: 13, color: Colors.errorText, marginTop: 8, lineHeight: 18 },

        selectField: {
            minHeight: 52,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 14,
            borderRadius: Radius.md,
            borderWidth: 1,
            borderColor: Colors.fillStrong,
            backgroundColor: Colors.surface,
        },
        selectFieldError: { borderColor: Colors.errorText },
        selectText: { fontSize: 16, color: Colors.textPrimary },
        selectPlaceholder: { color: Colors.textSecondary },

        chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
        chip: {
            minHeight: 40,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            paddingHorizontal: 14,
            borderRadius: Radius.full,
            borderWidth: 1,
            borderColor: Colors.fillStrong,
            backgroundColor: Colors.surface,
        },
        chipSelected: { backgroundColor: Colors.primary, borderColor: Colors.primary },
        chipText: { fontSize: 15, fontWeight: '500', color: Colors.textPrimary },
        chipTextSelected: { color: Colors.onPrimary, fontWeight: '600' },

        locateBox: { gap: 4 },
        locationCard: {
            flexDirection: 'row',
            gap: 12,
            padding: 14,
            borderRadius: Radius.lg,
            borderWidth: 1,
            borderColor: Colors.primaryBorder,
            backgroundColor: Colors.primaryLight,
        },
        locationIcon: {
            width: 36,
            height: 36,
            borderRadius: 18,
            backgroundColor: Colors.primary,
            alignItems: 'center',
            justifyContent: 'center',
        },
        locationText: { flex: 1, minWidth: 0, gap: 2 },
        locationTitle: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
        locationLabel: { fontSize: 14, color: Colors.textPrimary, lineHeight: 19 },
        locationCoords: { fontSize: 12, color: Colors.textSecondary, fontVariant: ['tabular-nums'] },
        locationActions: { flexDirection: 'row', gap: 20, marginTop: 8 },
        locationLink: { fontSize: 15, fontWeight: '600', color: Colors.primaryText },

        codeInput: { fontSize: 22, fontWeight: '600', letterSpacing: 6, fontVariant: ['tabular-nums'] },
        gstinInput: { letterSpacing: 1, fontVariant: ['tabular-nums'] },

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
        footerText: { fontSize: 15, color: Colors.textSecondary },
        footerLink: { paddingHorizontal: 8 },

        navigatingOverlay: {
            ...StyleSheet.absoluteFill,
            backgroundColor: `${Colors.background}F0`,
            justifyContent: 'center',
            alignItems: 'center',
            gap: 16,
            zIndex: 1000,
        },
        navigatingText: { fontSize: 17, fontWeight: '600', color: Colors.textPrimary },

        pickerScreen: { flex: 1, backgroundColor: Colors.background },
        pickerHeader: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
            paddingVertical: 12,
        },
        pickerTitle: { fontSize: 20, fontWeight: '700', color: Colors.textPrimary },
        pickerClose: { minHeight: 44, justifyContent: 'center' },
        pickerCloseText: { fontSize: 17, color: Colors.primaryText, fontWeight: '600' },
        pickerSearch: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            marginHorizontal: 16,
            marginBottom: 8,
            paddingHorizontal: 12,
            minHeight: 44,
            borderRadius: Radius.md,
            backgroundColor: Colors.fill,
        },
        pickerSearchInput: { flex: 1, fontSize: 16, color: Colors.textPrimary, paddingVertical: 8 },
        pickerRow: {
            minHeight: 52,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
        },
        pickerRowPressed: { backgroundColor: Colors.fill },
        pickerRowText: { fontSize: 17, color: Colors.textPrimary },
        pickerRowTextSelected: { fontWeight: '600', color: Colors.primaryText },
        pickerSeparator: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.separator, marginLeft: 16 },
        pickerEmpty: { textAlign: 'center', color: Colors.textSecondary, padding: 24, fontSize: 15 },
    })
);
