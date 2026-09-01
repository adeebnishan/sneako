const mongoose = require('mongoose');

const productSchema = new mongoose.Schema({
    name:        { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    category: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Category',
        required: true
    },
    // Base price — fallback and catalog default
    price:   { type: Number, required: true, min: 0 },
    // Overall stock — sum of all variant stocks
    stock:   { type: Number, required: true, default: 0, min: 0 },
    sizes:   [{ type: Number }],

    // Variant array with distinct size, price, and stock
    variants: [
        {
            size:  { type: Number, required: true },
            stock: { type: Number, required: true, min: 0, default: 0 },
            price: { type: Number, required: true, min: 0 }
        }
    ],

    images:    [{ type: String }],
    isDeleted: { type: Boolean, default: false },
    isListed:  { type: Boolean, default: true },

    reviews: [{
        userId:    { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        userName:  { type: String, required: true },
        rating:    { type: Number, required: true, min: 1, max: 5 },
        comment:   { type: String, required: true },
        createdAt: { type: Date, default: Date.now }
    }]
}, { timestamps: true });

module.exports = mongoose.model('Product', productSchema);