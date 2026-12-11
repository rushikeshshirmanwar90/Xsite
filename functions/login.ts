import apiClient from '@/utils/axiosConfig';
import { domain } from "../lib/domain";

// Type definitions for API responses
interface ApiResponse<T = any> {
  success?: boolean;
  data?: T;
  message?: string;
  error?: string;
  token?: string;
  user?: any;
}

interface UserData {
  _id?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  userType?: string;
  [key: string]: any;
}

interface FindUserResponse {
  isUser: {
    userType: string;
  };
}

export const getUser = async (email: string, userType: string): Promise<UserData | null> => {
  try {
    console.log("🌐 Fetching user data...");
    console.log("   Email:", email);
    console.log("   UserType:", userType);

    // ✅ FIX: Use correct endpoint based on userType
    // For clients, use /api/clients (plural) which supports email query.
    // Customers (flat/house buyers) and vendors (shops) read their own profile from the token.
    const endpoint =
      userType === "customer"
        ? `/api/customer/me`
        : userType === "vendor"
        ? `/api/vendor/me`
        : userType === "clients"
        ? `/api/clients?email=${email}`
        : `/api/${userType}?email=${email}`;

    console.log("   URL:", endpoint);

    // ✅ Use apiClient with Bearer token for user data fetching
    const res = await apiClient.get<ApiResponse<UserData>>(endpoint);

    console.log("📦 API Response Status:", res.status);
    console.log("📦 API Response Data:", JSON.stringify(res.data, null, 2));

    if (res.status === 200) {
      const userData = res.data.data;
      console.log("✅ Extracted user data:", JSON.stringify(userData, null, 2));
      console.log("✅ User data keys:", Object.keys(userData || {}));
      console.log("✅ Has _id?", !!userData?._id);
      console.log("✅ _id value:", userData?._id);
      console.log("✅ _id type:", typeof userData?._id);
      return userData || null;
    }
    return null;
  } catch (error) {
    console.error("❌ Failed to fetch user:", error);
    return null;
  }
};

export const confirmMail = async (email: string): Promise<{ verified: boolean; isUser: boolean; userType: string }> => {
  try {
    const res = await apiClient.post<FindUserResponse>(`/api/findUser`, {
      email: email,
    });

    const data = res.data.isUser;

    if (res.status === 200) {
      // User exists and is verified (has password)
      return { verified: true, isUser: true, userType: data.userType };
    } else if (res.status === 201) {
      // User exists but not verified (no password set)
      return { verified: false, isUser: true, userType: data.userType };
    } else {
      // Unexpected status
      return { verified: false, isUser: false, userType: "" };
    }
  } catch (error: any) {
    console.error("❌ Failed to confirm mail:", error);
    
    // ✅ FIX: Handle 404 status (user not found) specifically
    if (error.response?.status === 404) {
      return { verified: false, isUser: false, userType: "" };
    }
    
    // Other errors (network, server errors, etc.)
    return { verified: false, isUser: false, userType: "" };
  }
};

// The server creates and emails the code; the app never sees it.
export const sendOtp = async (email: string): Promise<{ success: boolean; error?: string }> => {
  try {
    await apiClient.post<ApiResponse>(`/api/auth/otp/send`, { email });
    return { success: true };
  } catch (error: any) {
    console.error("❌ Failed to send code:", error.response?.status, error.response?.data);
    return { success: false, error: error.response?.data?.message };
  }
};

// Checks the code on the server. On success returns a short-lived resetToken
// that /api/password needs to set the password.
export const verifyOtp = async (
  email: string,
  otp: string
): Promise<{ success: boolean; resetToken?: string; error?: string }> => {
  try {
    const res = await apiClient.post<ApiResponse<{ resetToken: string }>>(`/api/auth/otp/verify`, { email, otp });
    return { success: true, resetToken: res.data.data?.resetToken };
  } catch (error: any) {
    return { success: false, error: error.response?.data?.message };
  }
};

export const addPassword = async (
  resetToken: string,
  password: string
): Promise<{ success: boolean; message?: string; error?: string; token?: string; user?: any }> => {
  try {
    const res = await apiClient.post<ApiResponse>(`/api/password`, { resetToken, password });

    if (res.status === 200) {
      return {
        success: true,
        message: res.data.message || 'Password set successfully',
        token: res.data.token,
        user: res.data.user
      };
    }
    return { success: false, error: res.data.message || 'Failed to set password' };
  } catch (error: any) {
    console.error('❌ Add Password Error:', error.response?.status, error.response?.data);
    if (error.response) {
      return {
        success: false,
        error: error.response.data.message || error.response.data.error || 'Failed to set password'
      };
    }
    return { success: false, error: 'Network error occurred' };
  }
};

export const login = async (email: string, password: string): Promise<{ success: boolean; error?: string; token?: string; user?: any }> => {
  try {
    console.log('🌐 LOGIN API CALL:');
    console.log('  - Email:', email);
    console.log('  - URL:', `/api/login`);
    
    const res = await apiClient.post<ApiResponse>(`/api/login`, {
      email,
      password,
    });

    console.log('📦 LOGIN API RESPONSE:');
    console.log('  - Status:', res.status);
    console.log('  - Data:', JSON.stringify(res.data, null, 2));
    console.log('  - Token in data:', !!res.data.token);
    console.log('  - Data.data.token:', !!res.data.data?.token);

    if (res.status === 200) {
      const responseData = res.data;
      const token = responseData.token || responseData.data?.token;
      const user = responseData.user || responseData.data?.user;
      
      console.log('✅ LOGIN SUCCESS:');
      console.log('  - Token found:', !!token);
      console.log('  - User found:', !!user);
      
      return { 
        success: true,
        token: token,
        user: user
      };
    } else {
      return {
        success: false,
        error: res.data.message || "Login failed",
      };
    }
  } catch (error: any) {
    console.log("Failed to login");
    console.error('❌ LOGIN ERROR:', error.message);
    console.error('❌ ERROR RESPONSE:', error.response?.data);
    return {
      success: false,
      error:
        error.response?.data?.message || error.message || "An error occurred",
    };
  }
};

export const findUserType = async (email: string): Promise<{ success: boolean; userType: string }> => {
  try {
    const res = await apiClient.post<FindUserResponse>(`/api/findUser`, {
      email: email,
    });

    if (res.status === 200 || res.status === 201) {
      const data = res.data.isUser;
      return { success: true, userType: data.userType };
    } else {
      return { success: false, userType: "" };
    }
  } catch (error: any) {
    console.error("Failed to find user type:", error);
    
    // ✅ FIX: Handle 404 status (user not found) specifically
    if (error.response?.status === 404) {
      return { success: false, userType: "" };
    }
    
    return { success: false, userType: "" };
  }
};

// Starts a reset: the server emails a code. The current password keeps working
// until the user verifies the code and sets a new one.
export const forgetPassword = async (email: string): Promise<{ success: boolean; message?: string; error?: string }> => {
  try {
    const res = await apiClient.post<ApiResponse>(`/api/forget-password`, { email });
    return { success: true, message: res.data.message || "Code sent" };
  } catch (error: any) {
    console.error("❌ FORGET PASSWORD ERROR:", error.response?.status, error.response?.data);
    return {
      success: false,
      error: error.response?.data?.message || error.message || "An error occurred",
    };
  }
};
