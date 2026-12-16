const axios = require("axios");

// Authenticate and get access token
const authenticate = async () => {
    try {
        const response = await axios.post(
            'https://api.sandbox.co.in/authenticate',
            {},
            {
                headers: {
                    'x-api-key': process.env.SANDBOX_API_KEY,
                    'x-api-secret': process.env.SANDBOX_API_SECRET,
                    'x-api-version': '1.0'
                }
            }
        );
        
        if (response?.data?.data?.access_token) {
            return response.data.data.access_token;
        } else {
            throw new Error('Failed to get access token');
        }
    } catch (error) {
        console.error('KYC provider login error:', error.response?.data?.message || error.message);
        throw error;
    }
};

// Generate OTP for Aadhaar verification
const generateAadhaarOTP = async (aadhaarNumber) => {
    try {
        const accessToken = await authenticate();
        
        const requestBody = {
            "@entity": "in.co.sandbox.kyc.aadhaar.okyc.otp.request",
            "aadhaar_number": aadhaarNumber,
            "consent": "Y",
            "reason": "User verification for AbhyasiMatrimony matrimonial platform"
        };
        
        
        const response = await axios.post(
            'https://api.sandbox.co.in/kyc/aadhaar/okyc/otp',
            requestBody,
            {
                headers: {
                    'Authorization': accessToken,
                    'Content-Type': 'application/json',
                    'x-api-key': process.env.SANDBOX_API_KEY,
                    'x-api-version': '1.0'
                }
            }
        );
        
        
        return {
            success: true,
            data: response.data
        };
    } catch (error) {
        console.error('Aadhaar OTP error:', error.response?.status, error.response?.data?.message || error.message);
        return {
            success: false,
            error: error.response?.data || error.message
        };
    }
};

// Verify OTP and get Aadhaar details
const verifyAadhaarOTP = async (referenceId, otp) => {
    try {
        const accessToken = await authenticate();
        
        // Convert referenceId to string if it's a number
        const refIdString = String(referenceId);
        
        
        const response = await axios.post(
            'https://api.sandbox.co.in/kyc/aadhaar/okyc/otp/verify',
            {
                "@entity": "in.co.sandbox.kyc.aadhaar.okyc.request",
                "reference_id": refIdString,
                "otp": otp
            },
            {
                headers: {
                    'Authorization': accessToken,
                    'Content-Type': 'application/json',
                    'x-api-key': process.env.SANDBOX_API_KEY,
                    'x-api-version': '1.0'
                }
            }
        );
        
        
        return {
            success: true,
            data: response.data
        };
    } catch (error) {
        console.error('Aadhaar OTP check error:', error.response?.status, error.response?.data?.message || error.message);
        return {
            success: false,
            error: error.response?.data || error.message
        };
    }
};

module.exports = {
    generateAadhaarOTP,
    verifyAadhaarOTP
};
