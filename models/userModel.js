const mongoose = require('mongoose');

const transactionSchema = new mongoose.Schema({
    type: { 
        type: String, 
        enum: ['credit', 'debit'], 
        required: true 
    },
    amount: { 
        type: Number, 
        required: true 
    },
    description: { 
        type: String, 
        required: true 
    },
    status: { 
        type: String, 
        enum: ['Completed', 'Pending', 'Failed'], 
        default: 'Completed' 
    },
    date: { 
        type: Date, 
        default: Date.now 
    }
});

const userSchema = new mongoose.Schema({
    fullName:   { type: String, required: true },
    email:      { type: String, required: true, unique: true },
    password:   { type: String, required: true },
    phone:      { type: String, default: null },
    googleId:   { type: String, default: null },
    profileImage: { type: String, default: null },
    
    addresses: [{
        fullName: { type: String, required: true },
        phone: { type: String, required: true },
        email: { type: String },
        addressLine1: { type: String, required: true },
        addressLine2: { type: String },
        city: { type: String, required: true },
        state: { type: String, required: true },
        pincode: { type: String, required: true },
        addressType: { type: String, default: 'Home' },
        isDefault: { type: Boolean, default: false }
    }],
    
    referralCode: { type: String },
    is_blocked: { type: Boolean, default: false }, 
    isAdmin:    { type: Boolean, default: false },
    lastLogin:  { type: Date, default: null },
    wallet: {
        balance: { type: Number, default: 0 },
        transactions: [transactionSchema]
    }
}, { timestamps: true }); 

module.exports = mongoose.model('User', userSchema);