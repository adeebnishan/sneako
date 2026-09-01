const Product  = require('../../models/productModel');
const Category = require('../../models/categoryModel');
const Cart     = require('../../models/cartModel');
const Order    = require('../../models/orderModel');
const Razorpay = require('razorpay');

const MAX_QTY_PER_ITEM = 5;

const razorpayInstance = new Razorpay({
    key_id:     process.env.RAZORPAY_KEY_ID     || 'rzp_test_dummy_key',
    key_secret: process.env.RAZORPAY_KEY_SECRET || 'dummy_secret'
});

// Helper: Get specific variant price & stock for a selected size
function getVariantDetails(product, selectedSize) {
    if (!product) return { price: 0, stock: 0 };
    if (product.variants && product.variants.length > 0) {
        const matchingVariant = product.variants.find(v => Number(v.size) === Number(selectedSize));
        if (matchingVariant) {
            return {
                price: Number(matchingVariant.price) || Number(product.price) || 0,
                stock: Number(matchingVariant.stock) || 0
            };
        }
    }
    return {
        price: Number(product.price) || 0,
        stock: Number(product.stock) || 0
    };
}

// ─── LOAD SHOP ────────────────────────────────────────────────────────────────
exports.loadShop = async (req, res) => {
    try {
        const { category, size, price, search, sort } = req.query;

        let query = { isDeleted: false, isListed: { $ne: false } };

        if (category) {
            query.category = category;
        }

        if (size) {
            const sizesArray = Array.isArray(size) ? size : [size];
            query.sizes = { $in: sizesArray.filter(Boolean).map(Number) };
        }

        if (price) {
            const [min, max] = price.split('-');
            query.price = { $gte: Number(min) };
            if (max && max !== 'above') {
                query.price.$lte = Number(max);
            }
        }

        if (search && search.trim()) {
            query.$or = [
                { name:        { $regex: search.trim(), $options: 'i' } },
                { description: { $regex: search.trim(), $options: 'i' } }
            ];
        }

        let sortOption = { createdAt: -1 };
        if (sort === 'price_asc')  sortOption = { price: 1 };
        if (sort === 'price_desc') sortOption = { price: -1 };
        if (sort === 'name_asc')   sortOption = { name: 1 };
        if (sort === 'name_desc')  sortOption = { name: -1 };

        const products   = await Product.find(query).sort(sortOption).lean();
        const categories = await Category.find({ isDeleted: false }).lean();

        res.render('user/shop', {
            products,
            categories,
            currentFilters: {
                category: category || null,
                size:     size ? (Array.isArray(size) ? size : [size]) : [],
                price:    price  || null,
                search:   search || '',
                sort:     sort   || ''
            }
        });

    } catch (error) {
        console.error("Error loading shop:", error);
        res.status(500).send("Server Error");
    }
};

// ─── LOAD PRODUCT DETAILS ─────────────────────────────────────────────────────
exports.loadProductDetails = async (req, res) => {
    try {
        const productId = req.params.id;

        const product = await Product.findOne({ _id: productId, isDeleted: false })
            .populate('category')
            .lean();

        if (!product) {
            return res.status(404).redirect('/shop');
        }

        const categories = await Category.find({ isDeleted: false }).lean();

        const relatedProducts = await Product.find({
            category:  product.category ? product.category._id : null,
            _id:       { $ne: product._id },
            isDeleted: false,
            isListed:  { $ne: false }
        }).limit(4).lean();

        res.render('user/productDetails', { product, categories, relatedProducts });

    } catch (error) {
        console.error("Error loading product details:", error);
        res.status(500).send("Server Error");
    }
};

// ─── ADD TO CART (WITH VARIANT STOCK/PRICE) ──────────────────────────────────
exports.addToCart = async (req, res) => {
    try {
        const { productId, size, quantity } = req.body;
        const userId   = req.user._id;
        const qtyToAdd = parseInt(quantity, 10) || 1;

        const product = await Product.findOne({ _id: productId, isDeleted: false });
        if (!product) {
            return res.redirect('/shop');
        }

        if (product.isListed === false) {
            return res.redirect(`/product/${productId}?error=unavailable`);
        }

        const { stock: variantStock } = getVariantDetails(product, size);
        if (variantStock <= 0) {
            return res.redirect(`/product/${productId}?success=false&reason=outofstock`);
        }

        let cart = await Cart.findOne({ userId });

        if (!cart) {
            const safeQty = Math.min(qtyToAdd, variantStock, MAX_QTY_PER_ITEM);
            cart = new Cart({ userId, items: [{ productId, size, quantity: safeQty }] });
        } else {
            const existingItemIndex = cart.items.findIndex(item =>
                item.productId.toString() === productId && String(item.size) === String(size)
            );

            if (existingItemIndex > -1) {
                const currentQty = parseInt(cart.items[existingItemIndex].quantity, 10) || 0;
                cart.items[existingItemIndex].quantity = Math.min(currentQty + qtyToAdd, variantStock, MAX_QTY_PER_ITEM);
            } else {
                const safeQty = Math.min(qtyToAdd, variantStock, MAX_QTY_PER_ITEM);
                cart.items.push({ productId, size, quantity: safeQty });
            }
        }

        await cart.save();
        return res.redirect('/cart');

    } catch (error) {
        console.error("Error in addToCart controller:", error);
        return res.status(500).send("Error updating your cart selection.");
    }
};

// ─── LOAD CART ────────────────────────────────────────────────────────────────
exports.loadCart = async (req, res) => {
    try {
        const userId = req.user._id;
        const cart   = await Cart.findOne({ userId }).populate('items.productId');
        res.render('user/cart', { cart });
    } catch (error) {
        console.error("Error loading cart view:", error);
        res.status(500).send("Server Error loading your cart.");
    }
};

// ─── UPDATE CART QUANTITY (AJAX SUPPORTED) ────────────────────────────────────
exports.updateCartQuantity = async (req, res) => {
    try {
        const userId             = req.user._id;
        const { itemId, action } = req.body;

        const cart = await Cart.findOne({ userId }).populate('items.productId');
        if (!cart) {
            if (req.xhr || req.headers.accept?.includes('application/json') || req.headers['content-type']?.includes('application/json')) {
                return res.status(404).json({ success: false, message: 'Cart not found' });
            }
            return res.redirect('/cart');
        }

        const itemIndex = cart.items.findIndex(item => item._id.toString() === itemId);
        if (itemIndex === -1) {
            if (req.xhr || req.headers.accept?.includes('application/json') || req.headers['content-type']?.includes('application/json')) {
                return res.status(404).json({ success: false, message: 'Item not found in cart' });
            }
            return res.redirect('/cart');
        }

        const item = cart.items[itemIndex];
        const { price: itemUnitPrice, stock: stockLimit } = getVariantDetails(item.productId, item.size);
        let currentQty = parseInt(item.quantity, 10) || 1;

        if (action === 'increase') {
            if (currentQty >= stockLimit) {
                if (req.xhr || req.headers.accept?.includes('application/json') || req.headers['content-type']?.includes('application/json')) {
                    return res.status(400).json({ success: false, message: `Only ${stockLimit} units available for Size ${item.size}.` });
                }
            } else if (currentQty >= MAX_QTY_PER_ITEM) {
                if (req.xhr || req.headers.accept?.includes('application/json') || req.headers['content-type']?.includes('application/json')) {
                    return res.status(400).json({ success: false, message: `Maximum ${MAX_QTY_PER_ITEM} units allowed per item.` });
                }
            } else {
                cart.items[itemIndex].quantity = currentQty + 1;
            }
        } else if (action === 'decrease') {
            if (currentQty <= 1) {
                if (req.xhr || req.headers.accept?.includes('application/json') || req.headers['content-type']?.includes('application/json')) {
                    return res.status(400).json({ success: false, message: 'Minimum quantity is 1.' });
                }
            } else {
                cart.items[itemIndex].quantity = currentQty - 1;
            }
        }

        await cart.save();

        let subtotal = 0;
        for (let itm of cart.items) {
            if (itm.productId) {
                const { price } = getVariantDetails(itm.productId, itm.size);
                subtotal += price * itm.quantity;
            }
        }
        const deliveryFee = subtotal > 5000 || subtotal === 0 ? 0 : 150;
        const tax         = Math.round(subtotal * 0.18);
        const finalTotal  = subtotal + deliveryFee + tax;
        const itemTotal   = itemUnitPrice * cart.items[itemIndex].quantity;

        if (req.xhr || req.headers.accept?.includes('application/json') || req.headers['content-type']?.includes('application/json')) {
            return res.json({
                success:     true,
                quantity:    cart.items[itemIndex].quantity,
                itemTotal,
                subtotal,
                deliveryFee,
                tax,
                finalTotal
            });
        }

        res.redirect('/cart');
    } catch (error) {
        console.error("Error updating cart quantity:", error);
        if (req.xhr || req.headers.accept?.includes('application/json') || req.headers['content-type']?.includes('application/json')) {
            return res.status(500).json({ success: false, message: "Error processing item adjustment." });
        }
        res.status(500).send("Error processing item adjustment.");
    }
};

// ─── REMOVE FROM CART ─────────────────────────────────────────────────────────
exports.removeFromCart = async (req, res) => {
    try {
        const userId     = req.user._id;
        const { itemId } = req.body;
        await Cart.updateOne({ userId }, { $pull: { items: { _id: itemId } } });

        if (req.xhr || req.headers.accept?.includes('application/json') || req.headers['content-type']?.includes('application/json')) {
            const cart = await Cart.findOne({ userId }).populate('items.productId');
            let subtotal = 0;
            if (cart) {
                for (let itm of cart.items) {
                    if (itm.productId) {
                        const { price } = getVariantDetails(itm.productId, itm.size);
                        subtotal += price * itm.quantity;
                    }
                }
            }
            const deliveryFee = subtotal > 5000 || subtotal === 0 ? 0 : 150;
            const tax         = Math.round(subtotal * 0.18);
            const finalTotal  = subtotal + deliveryFee + tax;

            return res.json({
                success:      true,
                message:      "Item removed from cart",
                cartEmpty:    !cart || cart.items.length === 0,
                subtotal,
                deliveryFee,
                tax,
                finalTotal
            });
        }

        res.redirect('/cart');
    } catch (error) {
        console.error("Error removing item from cart:", error);
        if (req.xhr || req.headers.accept?.includes('application/json') || req.headers['content-type']?.includes('application/json')) {
            return res.status(500).json({ success: false, message: "Error dropping item from selection list." });
        }
        res.status(500).send("Error dropping item from selection list.");
    }
};

// ─── ADD PRODUCT REVIEW ───────────────────────────────────────────────────────
exports.addProductReview = async (req, res) => {
    try {
        const { productId, rating, comment } = req.body;
        const userId   = req.user._id;
        const userName = req.user.fullName || req.user.name || "Verified Buyer";

        const product = await Product.findById(productId);
        if (!product) return res.status(404).send("Product not found");

        product.reviews.push({
            userId,
            userName,
            rating:  parseInt(rating, 10),
            comment: comment.trim()
        });

        await product.save();
        return res.redirect(`/product/${productId}?reviewSuccess=true`);
    } catch (error) {
        console.error("Error adding review:", error);
        return res.status(500).send("Error submitting your review.");
    }
};

// ─── LOAD CHECKOUT ────────────────────────────────────────────────────────────
exports.loadCheckout = async (req, res) => {
    try {
        const userId = req.user._id;
        const cart   = await Cart.findOne({ userId }).populate('items.productId');

        if (!cart || cart.items.length === 0) {
            return res.redirect('/cart');
        }

        cart.items = cart.items.filter(item => item.productId != null);

        for (let item of cart.items) {
            const { stock } = getVariantDetails(item.productId, item.size);
            if (stock < item.quantity || stock <= 0) {
                return res.redirect('/cart?error=stock_mismatch');
            }
        }

        const addresses = req.user.addresses || [];
        res.render('user/checkout', { cart, addresses });
    } catch (error) {
        console.error("Error loading checkout:", error);
        res.status(500).send("Server Error loading checkout page.");
    }
};

// ─── PLACE ORDER (WITH VARIANT STOCK DEDUCTION) ───────────────────────────────
exports.placeOrder = async (req, res) => {
    try {
        const userId = req.user._id;
        const { selectedAddress, paymentMethod } = req.body;

        const cart = await Cart.findOne({ userId }).populate('items.productId');
        if (!cart || cart.items.length === 0) {
            return res.status(400).json({ success: false, message: "Your cart is empty!" });
        }

        const address = req.user.addresses.find(addr => addr._id.toString() === selectedAddress);
        if (!address) {
            return res.status(400).json({ success: false, message: "Invalid delivery address selected." });
        }

        let subtotal   = 0;
        let orderItems = [];

        for (let item of cart.items) {
            if (!item.productId) continue;

            const { price: itemPrice, stock: variantStock } = getVariantDetails(item.productId, item.size);

            if (variantStock < item.quantity) {
                return res.status(400).json({
                    success: false,
                    message: `Sorry, only ${variantStock} unit(s) of "${item.productId.name}" (Size ${item.size}) are available. Please update your cart.`
                });
            }

            subtotal += itemPrice * item.quantity;
            orderItems.push({
                productId: item.productId._id,
                name:      item.productId.name,
                price:     itemPrice,
                quantity:  item.quantity,
                size:      item.size,
                image:     (item.productId.images && item.productId.images.length > 0) ? item.productId.images[0] : ''
            });
        }

        const deliveryFee = subtotal > 5000 ? 0 : 150;
        const tax         = Math.round(subtotal * 0.18);
        const finalTotal  = subtotal + deliveryFee + tax;

        const newOrder = new Order({
            userId,
            items: orderItems,
            shippingAddress: {
                fullName:     address.fullName,
                phone:        address.phone,
                addressLine1: address.addressLine1,
                addressLine2: address.addressLine2 || '',
                city:         address.city,
                state:        address.state,
                pincode:      address.pincode,
                addressType:  address.addressType
            },
            paymentMethod,
            totalAmount:   finalTotal,
            paymentStatus: 'Pending'
        });

        await newOrder.save();

        if (paymentMethod === 'Razorpay') {
            const razorpayOrder = await razorpayInstance.orders.create({
                amount:   finalTotal * 100,
                currency: "INR",
                receipt:  newOrder._id.toString()
            });
            newOrder.razorpayOrderId = razorpayOrder.id;
            await newOrder.save();

            return res.status(200).json({
                success: true,
                method:  'Razorpay',
                order:   razorpayOrder,
                key_id:  process.env.RAZORPAY_KEY_ID || 'rzp_test_dummy_key'
            });
        }

        // Deduct overall stock and specific variant stock
        for (let item of cart.items) {
            await Product.updateOne(
                { _id: item.productId._id, "variants.size": Number(item.size) },
                {
                    $inc: {
                        stock: -item.quantity,
                        "variants.$.stock": -item.quantity
                    }
                }
            );
        }

        await Cart.findOneAndDelete({ userId });

        return res.status(200).json({ success: true, method: 'COD', message: "Order placed successfully!" });

    } catch (error) {
        console.error("Order Placement Error:", error);
        res.status(500).json({ success: false, message: "A server error occurred while processing your order." });
    }
};