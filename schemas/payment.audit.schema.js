const mongoose = require("mongoose");

const paymentAuditSchema = new mongoose.Schema({
    // Gateway-agnostic fields
    gateway_type: { type: String, default: 'RAZORPAY' }, // RAZORPAY, CASHFREE
    gateway_order_id: String, // Order ID from payment gateway
    order_id: String, // Internal order ID (receipt)
    order_amount: Number,
    order_currency: String,
    order_status: String,
    payment_session_id: String, // Session/Token ID
    
    // Who paid, and whether this order has already been turned into a membership
    user_id: mongoose.Schema.Types.ObjectId,
    activatedAt: { type: Date, default: null },
    notes: Object,
    
    // Customer details
    customer_details: Object,
    
    // Payment details (gateway-specific)
    payment_details: Object,
    
    // Raw gateway response for audit
    raw_response: Object,
    
    // Timestamp
    timeStamp: { type: Date, default: Date.now },
    
    // Legacy Cashfree fields (for backward compatibility)
    cf_order_id: Number
}, {
    timestamps: false // We use timeStamp field instead
});

// One row per gateway order
paymentAuditSchema.index({ gateway_order_id: 1 }, { unique: true, sparse: true });

// Fields that queries search by
paymentAuditSchema.index({ user_id: 1 });
paymentAuditSchema.index({ timeStamp: -1 });
const PaymentAudit = mongoose.model("payment_audit", paymentAuditSchema);
module.exports = PaymentAudit;
