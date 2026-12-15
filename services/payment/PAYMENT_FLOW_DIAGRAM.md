# Razorpay Payment Flow - Block Diagrams

## 📊 Complete Payment Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         PAYMENT SYSTEM ARCHITECTURE                        │
└─────────────────────────────────────────────────────────────────────────┘

┌──────────────┐         ┌──────────────┐         ┌──────────────┐
│   WEB APP    │         │  MOBILE APP  │         │  ADMIN PANEL  │
│  (Frontend)  │         │ (React Native│         │   (Optional) │
│              │         │   /Flutter)  │         │              │
└──────┬───────┘         └──────┬───────┘         └──────┬───────┘
       │                      │                        │
       │                      │                        │
       └──────────────────────┼────────────────────────┘
                              │
                              ▼
                    ┌──────────────────┐
                    │   BACKEND API    │
                    │  (Express.js)    │
                    │                  │
                    │  Controllers:    │
                    │  - buyMembership │
                    │  - verifyPayment │
                    └────────┬─────────┘
                             │
                             ▼
                    ┌──────────────────┐
                    │  PAYMENT SERVICE │
                    │   (Abstraction)   │
                    └────────┬─────────┘
                             │
                             ▼
                    ┌──────────────────┐
                    │ RAZORPAY GATEWAY │
                    │   (Implementation)│
                    └────────┬─────────┘
                             │
                             ▼
                    ┌──────────────────┐
                    │  RAZORPAY API    │
                    │  (External)      │
                    └──────────────────┘
```

---

## 🌐 WEB INTEGRATION FLOW (Step by Step)

```
┌─────────────────────────────────────────────────────────────────────────┐
│                    WEB PAYMENT FLOW - DETAILED STEPS                     │
└─────────────────────────────────────────────────────────────────────────┘

STEP 1: USER SELECTS MEMBERSHIP PLAN
┌─────────────┐
│   User      │
│  Clicks     │
│  "Buy Plan" │
└──────┬──────┘
       │
       ▼
┌─────────────────────────────────────────────────────────────────────┐
│  YOUR WEB FRONTEND CODE (What You Need to Implement)                │
│                                                                      │
│  1. User clicks membership purchase button                          │
│  2. Get membership ID from UI                                       │
│  3. Get user authentication token (JWT)                             │
│  4. Call backend API to create order                                │
└─────────────────────────────────────────────────────────────────────┘
       │
       │ JavaScript/React Code:
       │ const response = await fetch(
       │   `/api/dashboard/buyMembership/${membershipId}`,
       │   { headers: { 'Authorization': `Bearer ${token}` } }
       │ );
       │ const orderData = await response.json();
       │
       ▼
┌─────────────────────────────────────────────────────────────────────┐
│  BACKEND: buyMembership Controller                                  │
│  - Validates membership plan                                        │
│  - Validates user authentication                                    │
│  - Calls Payment Service                                            │
└─────────────────────────────────────────────────────────────────────┘
       │
       ▼
┌─────────────────────────────────────────────────────────────────────┐
│  PAYMENT SERVICE → RAZORPAY GATEWAY                                 │
│  - Creates Razorpay order                                           │
│  - Returns: orderId, keyId, amount, currency                        │
└─────────────────────────────────────────────────────────────────────┘
       │
       │ Response:
       │ {
       │   "orderId": "order_xxx",
       │   "keyId": "rzp_test_xxx",
       │   "amount": 10000,
       │   "currency": "INR"
       │ }
       │
       ▼
┌─────────────────────────────────────────────────────────────────────┐
│  YOUR WEB FRONTEND CODE (What You Need to Implement)                │
│                                                                      │
│  STEP 2: Initialize Razorpay Checkout                               │
│                                                                      │
│  Include Razorpay script in HTML:                                    │
│  <script src="https://checkout.razorpay.com/v1/checkout.js"></script>│
│                                                                      │
│  JavaScript Code:                                                    │
│  const options = {                                                   │
│    key: orderData.keyId,        // From backend                      │
│    amount: orderData.amount,    // From backend                      │
│    currency: orderData.currency,// From backend                     │
│    name: "Abhyasi Matrimony",                                        │
│    order_id: orderData.orderId, // From backend                      │
│    handler: function(response) {                                      │
│      // Payment successful - go to STEP 3                            │
│    }                                                                 │
│  };                                                                  │
│  const razorpay = new Razorpay(options);                            │
│  razorpay.open();  // Opens Razorpay payment popup                  │
└─────────────────────────────────────────────────────────────────────┘
       │
       ▼
┌─────────────────────────────────────────────────────────────────────┐
│  RAZORPAY CHECKOUT POPUP (Handled by Razorpay)                     │
│  - User enters card details                                          │
│  - User completes payment                                            │
│  - Razorpay processes payment                                        │
└─────────────────────────────────────────────────────────────────────┘
       │
       │ Payment Success Response:
       │ {
       │   razorpay_payment_id: "pay_xxx",
       │   razorpay_order_id: "order_xxx",
       │   razorpay_signature: "sig_xxx"
       │ }
       │
       ▼
┌─────────────────────────────────────────────────────────────────────┐
│  YOUR WEB FRONTEND CODE (What You Need to Implement)                │
│                                                                      │
│  STEP 3: Verify Payment with Backend                                │
│                                                                      │
│  In the handler function:                                            │
│  const verifyResponse = await fetch(                                 │
│    `/api/dashboard/verifyPayment/${response.razorpay_order_id}`,     │
│    { headers: { 'Authorization': `Bearer ${token}` } }               │
│  );                                                                  │
│  const result = await verifyResponse.json();                         │
│                                                                      │
│  if (result.status === 'success') {                                  │
│    // Show success message                                           │
│    // Update UI - membership activated                               │
│    // Redirect or refresh page                                       │
│  }                                                                   │
└─────────────────────────────────────────────────────────────────────┘
       │
       ▼
┌─────────────────────────────────────────────────────────────────────┐
│  BACKEND: verifyPayment Controller                                  │
│  - Calls Payment Service to verify with Razorpay                    │
│  - Checks payment status                                            │
│  - If PAID: Activates membership                                     │
│  - Saves payment audit record                                        │
└─────────────────────────────────────────────────────────────────────┘
       │
       ▼
┌─────────────────────────────────────────────────────────────────────┐
│  PAYMENT SERVICE → RAZORPAY GATEWAY                                 │
│  - Fetches order details from Razorpay                              │
│  - Verifies payment status                                           │
│  - Returns normalized response                                       │
└─────────────────────────────────────────────────────────────────────┘
       │
       ▼
┌─────────────┐
│   SUCCESS   │
│ Membership  │
│  Activated  │
└─────────────┘
```

---

## 📱 MOBILE APP INTEGRATION FLOW

```
┌─────────────────────────────────────────────────────────────────────────┐
│                 MOBILE APP PAYMENT FLOW - DETAILED STEPS                 │
└─────────────────────────────────────────────────────────────────────────┘

STEP 1: USER SELECTS MEMBERSHIP PLAN
┌─────────────┐
│   User      │
│  Taps       │
│  "Buy Plan" │
└──────┬──────┘
       │
       ▼
┌─────────────────────────────────────────────────────────────────────┐
│  YOUR MOBILE APP CODE (React Native/Flutter)                        │
│                                                                      │
│  STEP 1: Create Order via Backend API                               │
│                                                                      │
│  const response = await fetch(                                       │
│    `${API_URL}/api/dashboard/buyMembership/${membershipId}`,         │
│    {                                                                 │
│      headers: {                                                     │
│        'Authorization': `Bearer ${userToken}`,                      │
│        'Content-Type': 'application/json'                           │
│      }                                                               │
│    }                                                                 │
│  );                                                                  │
│  const orderData = await response.json();                           │
│                                                                      │
│  // orderData contains:                                             │
│  // - orderId: "order_xxx"                                          │
│  // - keyId: "rzp_test_xxx"                                         │
│  // - amount: 10000                                                 │
│  // - currency: "INR"                                               │
└─────────────────────────────────────────────────────────────────────┘
       │
       ▼
┌─────────────────────────────────────────────────────────────────────┐
│  YOUR MOBILE APP CODE (React Native)                                │
│                                                                      │
│  STEP 2: Install Razorpay SDK                                       │
│  npm install react-native-razorpay                                   │
│  cd ios && pod install  (for iOS)                                   │
│                                                                      │
│  STEP 3: Open Razorpay Checkout                                     │
│                                                                      │
│  import RazorpayCheckout from 'react-native-razorpay';              │
│                                                                      │
│  const options = {                                                   │
│    description: 'Membership Purchase',                               │
│    image: 'https://your-logo-url.com/logo.png',                      │
│    currency: orderData.currency,                                     │
│    key: orderData.keyId,          // From backend                    │
│    amount: orderData.amount.toString(), // Must be string            │
│    name: 'Abhyasi Matrimony',                                        │
│    order_id: orderData.orderId,   // From backend                   │
│    prefill: {                                                        │
│      email: userEmail,                                               │
│      contact: userPhone,                                             │
│      name: userName                                                  │
│    },                                                                │
│    theme: { color: '#3399cc' }                                      │
│  };                                                                  │
│                                                                      │
│  try {                                                               │
│    const razorpayResponse = await RazorpayCheckout.open(options);   │
│    // Payment successful - go to STEP 4                              │
│  } catch (error) {                                                   │
│    // Payment failed or cancelled                                    │
│  }                                                                   │
└─────────────────────────────────────────────────────────────────────┘
       │
       ▼
┌─────────────────────────────────────────────────────────────────────┐
│  RAZORPAY NATIVE SDK (Handled by Razorpay)                         │
│  - Opens native payment screen                                       │
│  - User enters payment details                                       │
│  - User completes payment                                           │
│  - Returns payment response                                          │
└─────────────────────────────────────────────────────────────────────┘
       │
       │ Payment Success Response:
       │ {
       │   razorpay_payment_id: "pay_xxx",
       │   razorpay_order_id: "order_xxx",
       │   razorpay_signature: "sig_xxx"
       │ }
       │
       ▼
┌─────────────────────────────────────────────────────────────────────┐
│  YOUR MOBILE APP CODE (React Native)                                │
│                                                                      │
│  STEP 4: Verify Payment with Backend                                │
│                                                                      │
│  const verifyResponse = await fetch(                                 │
│    `${API_URL}/api/dashboard/verifyPayment/${razorpayResponse.razorpay_order_id}`,│
│    {                                                                 │
│      headers: {                                                     │
│        'Authorization': `Bearer ${userToken}`,                       │
│        'Content-Type': 'application/json'                           │
│      }                                                               │
│    }                                                                 │
│  );                                                                  │
│                                                                      │
│  const result = await verifyResponse.json();                        │
│                                                                      │
│  if (result.status === 'success') {                                 │
│    Alert.alert('Success', 'Membership activated!');                │
│    // Update UI - refresh membership status                          │
│    // Navigate to success screen                                    │
│  } else {                                                            │
│    Alert.alert('Error', result.err);                               │
│  }                                                                   │
└─────────────────────────────────────────────────────────────────────┘
       │
       ▼
┌─────────────┐
│   SUCCESS   │
│ Membership  │
│  Activated  │
└─────────────┘
```

---

## 🔄 BACKEND FLOW (Internal Process)

```
┌─────────────────────────────────────────────────────────────────────────┐
│                      BACKEND INTERNAL FLOW                               │
└─────────────────────────────────────────────────────────────────────────┘

REQUEST: GET /api/dashboard/buyMembership/:id
┌─────────────────────────────────────────────────────────────────────┐
│  dashboard.controller.js - buyMembership()                          │
│                                                                      │
│  1. Extract membership ID from params                               │
│  2. Get user ID from JWT token (req.userId)                         │
│  3. Fetch membership data from database                             │
│  4. Fetch user data from database                                   │
│  5. Validate membership and user                                    │
│  6. Prepare order data:                                             │
│     {                                                                │
│       amount: membershipData.membershipAmount,                      │
│       currency: membershipData.currency,                            │
│       orderId: timestamp,                                           │
│       customer: { id, name, email, phone },                         │
│       metadata: { membership_id }                                   │
│     }                                                                │
│  7. Call paymentService.createOrder(orderData)                      │
└─────────────────────────────────────────────────────────────────────┘
       │
       ▼
┌─────────────────────────────────────────────────────────────────────┐
│  paymentService.js - createOrder()                                  │
│                                                                      │
│  1. Get current gateway (RazorpayGateway)                           │
│  2. Call gateway.createOrder(orderData)                             │
└─────────────────────────────────────────────────────────────────────┘
       │
       ▼
┌─────────────────────────────────────────────────────────────────────┐
│  razorpayGateway.js - createOrder()                                 │
│                                                                      │
│  1. Convert amount to paise (amount * 100)                          │
│  2. Prepare Razorpay order payload:                                 │
│     {                                                                │
│       amount: 10000,        // in paise                              │
│       currency: "INR",                                               │
│       receipt: "order_123",                                          │
│       notes: { membership_id: "..." }                               │
│     }                                                                │
│  3. Call razorpay.orders.create(payload)                          │
│  4. Normalize response:                                             │
│     {                                                                │
│       orderId: razorpayOrder.id,                                    │
│       keyId: process.env.RAZORPAY_KEY_ID,                           │
│       amount: razorpayOrder.amount,                                 │
│       currency: razorpayOrder.currency                               │
│     }                                                                │
│  5. Return normalized response                                      │
└─────────────────────────────────────────────────────────────────────┘
       │
       │ Response flows back to controller
       │
       ▼
┌─────────────────────────────────────────────────────────────────────┐
│  dashboard.controller.js - buyMembership()                          │
│                                                                      │
│  8. Return response to frontend                                     │
│     {                                                                │
│       orderId, keyId, amount, currency, etc.                        │
│     }                                                                │
└─────────────────────────────────────────────────────────────────────┘


REQUEST: GET /api/dashboard/verifyPayment/:orderID
┌─────────────────────────────────────────────────────────────────────┐
│  dashboard.controller.js - verifyPayment()                          │
│                                                                      │
│  1. Extract order ID from params                                    │
│  2. Get user ID from JWT token                                       │
│  3. Validate order ID and user                                      │
│  4. Call paymentService.verifyPayment(orderID)                      │
└─────────────────────────────────────────────────────────────────────┘
       │
       ▼
┌─────────────────────────────────────────────────────────────────────┐
│  paymentService.js - verifyPayment()                                │
│                                                                      │
│  1. Get current gateway (RazorpayGateway)                           │
│  2. Call gateway.verifyPayment(orderID)                            │
└─────────────────────────────────────────────────────────────────────┘
       │
       ▼
┌─────────────────────────────────────────────────────────────────────┐
│  razorpayGateway.js - verifyPayment()                              │
│                                                                      │
│  1. Call razorpay.orders.fetch(orderID)                             │
│  2. Call razorpay.orders.fetchPayments(orderID)                      │
│  3. Normalize response:                                             │
│     {                                                                │
│       orderStatus: "PAID" (normalized),                             │
│       orderAmount: amount / 100,                                    │
│       paymentDetails: { ... },                                      │
│       notes: { membership_id: "..." }                               │
│     }                                                                │
│  4. Return normalized response                                      │
└─────────────────────────────────────────────────────────────────────┘
       │
       │ Response flows back to controller
       │
       ▼
┌─────────────────────────────────────────────────────────────────────┐
│  dashboard.controller.js - verifyPayment()                          │
│                                                                      │
│  5. Check if orderStatus === "PAID"                                 │
│  6. If PAID:                                                         │
│     - Get membership_id from notes                                   │
│     - Fetch membership plan                                          │
│     - Update user membership:                                        │
│       * membershipStartDate = now                                    │
│       * memberShipExpiryDate = now + duration                        │
│       * planName = membership.planName                               │
│       * heartCoins += membership.heartCoins                         │
│     - Save payment audit record                                     │
│  7. Return success/error response                                  │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 📋 WHAT YOU NEED TO DO IN WEB FRONTEND

```
┌─────────────────────────────────────────────────────────────────────────┐
│              WEB FRONTEND IMPLEMENTATION CHECKLIST                       │
└─────────────────────────────────────────────────────────────────────────┘

✅ STEP 1: Include Razorpay Script
   ┌─────────────────────────────────────────────────────────────────┐
   │ Add to your HTML <head> or before closing </body>:               │
   │                                                                 │
   │ <script src="https://checkout.razorpay.com/v1/checkout.js">    │
   │ </script>                                                       │
   └─────────────────────────────────────────────────────────────────┘

✅ STEP 2: Create Order Function
   ┌─────────────────────────────────────────────────────────────────┐
   │ async function createPaymentOrder(membershipId, userToken) {     │
   │   try {                                                          │
   │     const response = await fetch(                                │
   │       `/api/dashboard/buyMembership/${membershipId}`,           │
   │       {                                                          │
   │         headers: {                                               │
   │           'Authorization': `Bearer ${userToken}`,                │
   │           'Content-Type': 'application/json'                    │
   │         }                                                        │
   │       }                                                          │
   │     );                                                           │
   │                                                                  │
   │     if (!response.ok) {                                         │
   │       throw new Error('Failed to create order');                │
   │     }                                                            │
   │                                                                  │
   │     const orderData = await response.json();                    │
   │     return orderData;  // Contains: orderId, keyId, amount, etc.│
   │   } catch (error) {                                             │
   │     console.error('Order creation error:', error);             │
   │     throw error;                                                │
   │   }                                                              │
   │ }                                                                │
   └─────────────────────────────────────────────────────────────────┘

✅ STEP 3: Open Razorpay Checkout Function
   ┌─────────────────────────────────────────────────────────────────┐
   │ function openRazorpayCheckout(orderData, userData) {            │
   │   const options = {                                              │
   │     key: orderData.keyId,        // From backend                │
   │     amount: orderData.amount,     // In paise (already from API) │
   │     currency: orderData.currency,                               │
   │     name: "Abhyasi Matrimony",                                   │
   │     description: "Membership Purchase",                         │
   │     order_id: orderData.orderId, // Razorpay order ID          │
   │     handler: async function(response) {                          │
   │       // This runs when payment is successful                   │
   │       console.log('Payment ID:', response.razorpay_payment_id); │
   │       console.log('Order ID:', response.razorpay_order_id);     │
   │       console.log('Signature:', response.razorpay_signature);  │
   │                                                                  │
   │       // Call verify payment function                           │
   │       await verifyPayment(response.razorpay_order_id);         │
   │     },                                                           │
   │     prefill: {                                                   │
   │       name: userData.name,                                       │
   │       email: userData.email,                                    │
   │       contact: userData.phoneNumber                              │
   │     },                                                           │
   │     theme: {                                                     │
   │       color: "#3399cc"  // Your brand color                     │
   │     },                                                           │
   │     modal: {                                                     │
   │       ondismiss: function() {                                   │
   │         console.log('Payment cancelled by user');               │
   │       }                                                          │
   │     }                                                            │
   │   };                                                             │
   │                                                                  │
   │   const razorpay = new Razorpay(options);                       │
   │   razorpay.open();  // Opens payment popup                      │
   │ }                                                                │
   └─────────────────────────────────────────────────────────────────┘

✅ STEP 4: Verify Payment Function
   ┌─────────────────────────────────────────────────────────────────┐
   │ async function verifyPayment(orderId, userToken) {               │
   │   try {                                                          │
   │     const response = await fetch(                                │
   │       `/api/dashboard/verifyPayment/${orderId}`,                 │
   │       {                                                          │
   │         headers: {                                               │
   │           'Authorization': `Bearer ${userToken}`,                │
   │           'Content-Type': 'application/json'                    │
   │         }                                                        │
   │       }                                                          │
   │     );                                                           │
   │                                                                  │
   │     const result = await response.json();                        │
   │                                                                  │
   │     if (result.status === 'success') {                          │
   │       // Show success message                                   │
   │       alert('Membership activated successfully!');              │
   │       // Update UI - refresh membership status                  │
   │       // Redirect to membership page or reload                  │
   │       window.location.reload();                                 │
   │     } else {                                                     │
   │       alert('Payment verification failed: ' + result.err);    │
   │     }                                                            │
   │   } catch (error) {                                             │
   │     console.error('Verification error:', error);               │
   │     alert('Error verifying payment. Please contact support.');  │
   │   }                                                              │
   │ }                                                                │
   └─────────────────────────────────────────────────────────────────┘

✅ STEP 5: Complete Purchase Flow (Main Function)
   ┌─────────────────────────────────────────────────────────────────┐
   │ async function purchaseMembership(membershipId, userToken, userData) {│
   │   try {                                                          │
   │     // Show loading state                                       │
   │     setLoading(true);                                            │
   │                                                                  │
   │     // Step 1: Create order                                     │
   │     const orderData = await createPaymentOrder(membershipId, userToken);│
   │                                                                  │
   │     // Step 2: Open Razorpay checkout                          │
   │     openRazorpayCheckout(orderData, userData);                  │
   │                                                                  │
   │     // Note: verifyPayment will be called automatically         │
   │     // in the handler function when payment succeeds            │
   │                                                                  │
   │   } catch (error) {                                             │
   │     console.error('Purchase error:', error);                   │
   │     alert('Failed to initiate payment. Please try again.');     │
   │   } finally {                                                    │
   │     setLoading(false);                                           │
   │   }                                                              │
   │ }                                                                │
   └─────────────────────────────────────────────────────────────────┘

✅ STEP 6: Use in Your Component
   ┌─────────────────────────────────────────────────────────────────┐
   │ // React Example                                                 │
   │ function MembershipCard({ membership, userToken, userData }) {   │
   │   const [loading, setLoading] = useState(false);                │
   │                                                                  │
   │   const handlePurchase = async () => {                          │
   │     await purchaseMembership(                                    │
   │       membership._id,                                            │
   │       userToken,                                                  │
   │       userData                                                    │
   │     );                                                           │
   │   };                                                             │
   │                                                                  │
   │   return (                                                       │
   │     <button onClick={handlePurchase} disabled={loading}>        │
   │       {loading ? 'Processing...' : 'Buy Membership'}            │
   │     </button>                                                    │
   │   );                                                             │
   │ }                                                                │
   └─────────────────────────────────────────────────────────────────┘
```

---

## 🔑 KEY POINTS FOR WEB INTEGRATION

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         IMPORTANT NOTES                                 │
└─────────────────────────────────────────────────────────────────────────┘

1. RAZORPAY SCRIPT
   ✅ Must include: <script src="https://checkout.razorpay.com/v1/checkout.js">
   ✅ Load before using Razorpay class

2. ORDER CREATION
   ✅ Call backend API: GET /api/dashboard/buyMembership/:id
   ✅ Pass Authorization header with JWT token
   ✅ Get back: orderId, keyId, amount, currency

3. RAZORPAY CHECKOUT
   ✅ Use orderId from backend (NOT your own order ID)
   ✅ Use keyId from backend (NOT hardcoded)
   ✅ Amount is already in paise from backend
   ✅ handler function runs when payment succeeds

4. PAYMENT VERIFICATION
   ✅ Always verify on backend (never trust frontend)
   ✅ Use razorpay_order_id from handler response
   ✅ Call: GET /api/dashboard/verifyPayment/:orderId
   ✅ Update UI only after successful verification

5. ERROR HANDLING
   ✅ Handle network errors
   ✅ Handle payment cancellation
   ✅ Handle verification failures
   ✅ Show user-friendly error messages

6. SECURITY
   ❌ NEVER expose RAZORPAY_KEY_SECRET in frontend
   ✅ Always use keyId from backend
   ✅ Always verify payments on backend
   ✅ Use HTTPS in production
```

---

## 📱 WHAT YOU NEED TO DO IN MOBILE APP

```
┌─────────────────────────────────────────────────────────────────────────┐
│           MOBILE APP IMPLEMENTATION CHECKLIST                           │
└─────────────────────────────────────────────────────────────────────────┘

✅ STEP 1: Install Razorpay SDK
   ┌─────────────────────────────────────────────────────────────────┐
   │ # React Native                                                   │
   │ npm install react-native-razorpay                                │
   │ cd ios && pod install  # For iOS                                 │
   │                                                                  │
   │ # Flutter                                                        │
   │ Add to pubspec.yaml:                                             │
   │   razorpay_flutter: ^1.3.0                                       │
   └─────────────────────────────────────────────────────────────────┘

✅ STEP 2: Create Order Function (Same as Web)
   ┌─────────────────────────────────────────────────────────────────┐
   │ const createOrder = async (membershipId, token) => {            │
   │   const response = await fetch(                                 │
   │     `${API_BASE_URL}/api/dashboard/buyMembership/${membershipId}`,│
   │     {                                                            │
   │       headers: {                                                 │
   │         'Authorization': `Bearer ${token}`,                      │
   │         'Content-Type': 'application/json'                     │
   │       }                                                          │
   │     }                                                            │
   │   );                                                             │
   │   return await response.json();                                 │
   │ };                                                               │
   └─────────────────────────────────────────────────────────────────┘

✅ STEP 3: Open Razorpay Checkout (React Native)
   ┌─────────────────────────────────────────────────────────────────┐
   │ import RazorpayCheckout from 'react-native-razorpay';           │
   │                                                                  │
   │ const openRazorpay = async (orderData, userData) => {          │
   │   try {                                                          │
   │     const options = {                                            │
   │       description: 'Membership Purchase',                        │
   │       image: 'https://your-logo-url.com/logo.png',               │
   │       currency: orderData.currency,                              │
   │       key: orderData.keyId,                                      │
   │       amount: orderData.amount.toString(), // Must be string!   │
   │       name: 'Abhyasi Matrimony',                                 │
   │       order_id: orderData.orderId,                             │
   │       prefill: {                                                │
   │         email: userData.email,                                  │
   │         contact: userData.phoneNumber,                          │
   │         name: userData.name                                      │
   │       },                                                         │
   │       theme: { color: '#3399cc' }                               │
   │     };                                                           │
   │                                                                  │
   │     const razorpayResponse = await RazorpayCheckout.open(options);│
   │     // Payment successful - verify now                          │
   │     await verifyPayment(razorpayResponse.razorpay_order_id);     │
   │   } catch (error) {                                             │
   │     if (error.code !== 'RazorpayCheckout') {                    │
   │       // User cancelled                                          │
   │       Alert.alert('Cancelled', 'Payment was cancelled');         │
   │     } else {                                                     │
   │       Alert.alert('Error', error.description);                  │
   │     }                                                            │
   │   }                                                              │
   │ };                                                               │
   └─────────────────────────────────────────────────────────────────┘

✅ STEP 4: Verify Payment (Same as Web)
   ┌─────────────────────────────────────────────────────────────────┐
   │ const verifyPayment = async (orderId, token) => {               │
   │   try {                                                          │
   │     const response = await fetch(                                │
   │       `${API_BASE_URL}/api/dashboard/verifyPayment/${orderId}`,  │
   │       {                                                          │
   │         headers: {                                               │
   │           'Authorization': `Bearer ${token}`,                     │
   │           'Content-Type': 'application/json'                    │
   │         }                                                        │
   │       }                                                          │
   │     );                                                           │
   │                                                                  │
   │     const result = await response.json();                        │
   │                                                                  │
   │     if (result.status === 'success') {                          │
   │       Alert.alert('Success', 'Membership activated!');         │
   │       // Refresh membership status                             │
   │     } else {                                                     │
   │       Alert.alert('Error', result.err);                        │
   │     }                                                            │
   │   } catch (error) {                                             │
   │     Alert.alert('Error', 'Failed to verify payment');          │
   │   }                                                              │
   │ };                                                               │
   └─────────────────────────────────────────────────────────────────┘
```

---

## 🎯 COMPLETE FLOW SUMMARY

```
USER ACTION
    │
    ▼
[1] User clicks "Buy Membership"
    │
    ▼
[2] Frontend calls: GET /api/dashboard/buyMembership/:id
    │
    ▼
[3] Backend creates Razorpay order
    │
    ▼
[4] Backend returns: { orderId, keyId, amount, currency }
    │
    ▼
[5] Frontend opens Razorpay Checkout
    │   (Web: Popup | Mobile: Native screen)
    │
    ▼
[6] User enters payment details & pays
    │
    ▼
[7] Razorpay processes payment
    │
    ▼
[8] Payment success → handler function called
    │
    ▼
[9] Frontend calls: GET /api/dashboard/verifyPayment/:orderId
    │
    ▼
[10] Backend verifies with Razorpay
    │
    ▼
[11] Backend activates membership
    │
    ▼
[12] Frontend shows success & updates UI
```

---

This diagram shows the complete flow. Follow the steps in the "WHAT YOU NEED TO DO" sections to implement in your web and mobile apps.


