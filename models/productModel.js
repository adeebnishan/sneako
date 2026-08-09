const mongoose = require('mongoose');

const productSchema = new mongoose.Schema({
    name:        { type: String, required: true, trim: true },
    description: { type: String, required: true },
    category: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Category',
        required: true
    },
    price:   { type: Number, required: true },
    stock:   { type: Number, required: true, default: 0 },
    sizes:   [{ type: Number }],
    images:  [{ type: String }],
    isDeleted: { type: Boolean, default: false },

    // FIX #6: isListed field — admin can block/unblock a product from storefront
    isListed: { type: Boolean, default: true },

    reviews: [{
        userId:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        userName: { type: String, required: true },
        rating:   { type: Number, required: true, min: 1, max: 5 },
        comment:  { type: String, required: true },
        createdAt:{ type: Date, default: Date.now }
    }]

}, { timestamps: true });

module.exports = mongoose.model('Product', productSchema);