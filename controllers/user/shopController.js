const crypto   = require('crypto');
const Product  = require('../../models/productModel');
const Category = require('../../models/categoryModel');
const Cart     = require('../../models/cartModel');
const Order    = require('../../models/orderModel');
const User     = require('../../models/userModel');
const Coupon   = require('../../models/couponModel');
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

        const user = await User.findById(userId).lean();
        const addresses = (user && user.addresses) || [];
        const walletBalance = (user && user.wallet && user.wallet.balance) ? user.wallet.balance : 0;
        const appliedCoupon = req.session.appliedCoupon || null;

        res.render('user/checkout', { cart, addresses, walletBalance, appliedCoupon });
    } catch (error) {
        console.error("Error loading checkout:", error);
        res.status(500).send("Server Error loading checkout page.");
    }
};

// ─── APPLY COUPON (AJAX) ──────────────────────────────────────────────────────
exports.applyCoupon = async (req, res) => {
    try {
        const { code } = req.body;
        const userId = req.user._id;

        if (!code || !code.trim()) {
            return res.status(400).json({ success: false, message: "Please enter a coupon code." });
        }

        const coupon = await Coupon.findOne({
            code: code.trim().toUpperCase(),
            isDeleted: false,
            isActive: true
        });

        if (!coupon) {
            return res.status(400).json({ success: false, message: "Invalid coupon code." });
        }

        const now = new Date();
        if (now < new Date(coupon.validFrom)) {
            return res.status(400).json({ success: false, message: "This coupon is not yet active." });
        }
        if (now > new Date(coupon.validTill)) {
            return res.status(400).json({ success: false, message: "This coupon has expired." });
        }

        // Check per-user limit
        const userUsage = coupon.usedUsers.find(u => u.userId.toString() === userId.toString());
        if (userUsage && userUsage.usageCount >= coupon.userLimit) {
            return res.status(400).json({ success: false, message: "You have reached the usage limit for this coupon." });
        }

        // Cart subtotal
        const cart = await Cart.findOne({ userId }).populate('items.productId');
        if (!cart || cart.items.length === 0) {
            return res.status(400).json({ success: false, message: "Your cart is empty." });
        }

        let subtotal = 0;
        for (let item of cart.items) {
            if (item.productId) {
                const { price } = getVariantDetails(item.productId, item.size);
                subtotal += price * item.quantity;
            }
        }

        if (subtotal < coupon.minCartAmount) {
            return res.status(400).json({ 
                success: false, 
                message: `Minimum order amount to apply this coupon is ₹${coupon.minCartAmount}.` 
            });
        }

        // Calculate discount
        let discount = 0;
        if (coupon.discountType === 'Percentage') {
            discount = Math.round((subtotal * coupon.discountValue) / 100);
            if (coupon.maxDiscountAmount && discount > coupon.maxDiscountAmount) {
                discount = coupon.maxDiscountAmount;
            }
        } else {
            discount = coupon.discountValue;
        }

        discount = Math.min(discount, subtotal);

        req.session.appliedCoupon = {
            code: coupon.code,
            couponId: coupon._id,
            discount: discount
        };

        const deliveryFee = subtotal > 5000 || subtotal === 0 ? 0 : 150;
        const tax = Math.round(subtotal * 0.18);
        const finalTotal = Math.max(0, subtotal + deliveryFee + tax - discount);

        return res.status(200).json({
            success: true,
            message: `Coupon "${coupon.code}" applied! You saved ₹${discount}.`,
            discount,
            finalTotal,
            code: coupon.code
        });

    } catch (error) {
        console.error("Apply Coupon Error:", error);
        return res.status(500).json({ success: false, message: "Server error while applying coupon." });
    }
};

// ─── REMOVE COUPON (AJAX) ─────────────────────────────────────────────────────
exports.removeCoupon = async (req, res) => {
    try {
        const userId = req.user._id;
        delete req.session.appliedCoupon;

        const cart = await Cart.findOne({ userId }).populate('items.productId');
        let subtotal = 0;
        if (cart) {
            for (let item of cart.items) {
                if (item.productId) {
                    const { price } = getVariantDetails(item.productId, item.size);
                    subtotal += price * item.quantity;
                }
            }
        }

        const deliveryFee = subtotal > 5000 || subtotal === 0 ? 0 : 150;
        const tax = Math.round(subtotal * 0.18);
        const finalTotal = subtotal + deliveryFee + tax;

        return res.status(200).json({
            success: true,
            message: "Coupon removed.",
            finalTotal
        });
    } catch (error) {
        console.error("Remove Coupon Error:", error);
        return res.status(500).json({ success: false, message: "Server error removing coupon." });
    }
};

// ─── PLACE ORDER (INITIATE COD, WALLET OR RAZORPAY) ──────────────────────────
exports.placeOrder = async (req, res) => {
    try {
        const userId = req.user._id;
        const { selectedAddress, paymentMethod } = req.body;

        const cart = await Cart.findOne({ userId }).populate('items.productId');
        if (!cart || cart.items.length === 0) {
            return res.status(400).json({ success: false, message: "Your cart is empty!" });
        }

        const user = await User.findById(userId);
        const address = user.addresses.find(addr => addr._id.toString() === selectedAddress);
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
        
        // Read applied coupon discount
        let couponDiscount = 0;
        let couponCode = null;
        if (req.session.appliedCoupon) {
            couponDiscount = Number(req.session.appliedCoupon.discount) || 0;
            couponCode = req.session.appliedCoupon.code || null;
        }

        const finalTotal  = Math.max(0, subtotal + deliveryFee + tax - couponDiscount);

        // WALLET PAYMENT PATH
        if (paymentMethod === 'Wallet') {
            const currentWalletBal = (user.wallet && user.wallet.balance) ? user.wallet.balance : 0;
            if (currentWalletBal < finalTotal) {
                return res.status(400).json({
                    success: false,
                    message: `Insufficient Wallet Balance. Your balance is ₹${currentWalletBal.toFixed(2)}, but order total is ₹${finalTotal}.`
                });
            }

            // Create completed order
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
                paymentMethod: 'Wallet',
                totalAmount:   finalTotal,
                couponCode:    couponCode,
                couponDiscount: couponDiscount,
                paymentStatus: 'Paid',
                orderStatus:   'Processing'
            });
            await newOrder.save();

            // Deduct from Wallet & log debit transaction
            user.wallet.balance -= finalTotal;
            user.wallet.transactions.push({
                type: 'debit',
                amount: finalTotal,
                description: `Order Purchase #${newOrder._id.toString().slice(-6).toUpperCase()}`,
                status: 'Completed',
                date: new Date()
            });
            await user.save();

            // Deduct product inventory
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

            // Record Coupon Usage & clear coupon from session
            if (couponCode) {
                await Coupon.findOneAndUpdate(
                    { code: couponCode, "usedUsers.userId": userId },
                    { $inc: { "usedUsers.$.usageCount": 1 } }
                );
                await Coupon.findOneAndUpdate(
                    { code: couponCode, "usedUsers.userId": { $ne: userId } },
                    { $push: { usedUsers: { userId, usageCount: 1 } } }
                );
                delete req.session.appliedCoupon;
            }

            // Clear user's cart
            await Cart.findOneAndDelete({ userId });

            return res.status(200).json({ 
                success: true, 
                method: 'Wallet', 
                orderId: newOrder._id,
                message: "Order placed using Wallet balance successfully!" 
            });
        }

        // COD OR RAZORPAY PATH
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
            couponCode:    couponCode,
            couponDiscount: couponDiscount,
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
                success:     true,
                method:      'Razorpay',
                order:       razorpayOrder,
                order_db_id: newOrder._id,
                key_id:      process.env.RAZORPAY_KEY_ID || 'rzp_test_dummy_key'
            });
        }

        // COD Path: Deduct overall stock and specific variant stock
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

        // Record Coupon Usage & clear coupon from session
        if (couponCode) {
            await Coupon.findOneAndUpdate(
                { code: couponCode, "usedUsers.userId": userId },
                { $inc: { "usedUsers.$.usageCount": 1 } }
            );
            await Coupon.findOneAndUpdate(
                { code: couponCode, "usedUsers.userId": { $ne: userId } },
                { $push: { usedUsers: { userId, usageCount: 1 } } }
            );
            delete req.session.appliedCoupon;
        }

        await Cart.findOneAndDelete({ userId });

        return res.status(200).json({ 
            success: true, 
            method: 'COD', 
            orderId: newOrder._id,
            message: "Order placed successfully!" 
        });

    } catch (error) {
        console.error("Order Placement Error:", error);
        res.status(500).json({ success: false, message: "A server error occurred while processing your order." });
    }
};

// ─── VERIFY RAZORPAY PAYMENT (HMAC-SHA256) ────────────────────────────────────
exports.verifyPayment = async (req, res) => {
    try {
        const userId = req.user._id;
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

        const secret = process.env.RAZORPAY_KEY_SECRET || 'dummy_secret';

        const generatedSignature = crypto
            .createHmac('sha256', secret)
            .update(razorpay_order_id + '|' + razorpay_payment_id)
            .digest('hex');

        if (generatedSignature !== razorpay_signature) {
            return res.status(400).json({ 
                success: false, 
                message: 'Payment verification failed: Signature mismatch.' 
            });
        }

        let order = await Order.findOne({ razorpayOrderId: razorpay_order_id });
        if (!order && userId) {
            order = await Order.findOne({ userId, paymentMethod: 'Razorpay', paymentStatus: 'Pending' }).sort({ createdAt: -1 });
        }

        if (order) {
            order.paymentStatus = 'Paid';
            order.razorpayPaymentId = razorpay_payment_id;
            order.razorpayOrderId = razorpay_order_id;
            await order.save();

            // Record Coupon Usage for Razorpay order
            if (order.couponCode) {
                await Coupon.findOneAndUpdate(
                    { code: order.couponCode, "usedUsers.userId": userId },
                    { $inc: { "usedUsers.$.usageCount": 1 } }
                );
                await Coupon.findOneAndUpdate(
                    { code: order.couponCode, "usedUsers.userId": { $ne: userId } },
                    { $push: { usedUsers: { userId, usageCount: 1 } } }
                );
            }
        }

        delete req.session.appliedCoupon;

        const cart = await Cart.findOne({ userId });
        if (cart && cart.items.length > 0) {
            for (let item of cart.items) {
                if (!item.productId) continue;
                try {
                    await Product.updateOne(
                        { _id: item.productId, "variants.size": Number(item.size) },
                        {
                            $inc: {
                                stock: -item.quantity,
                                "variants.$.stock": -item.quantity
                            }
                        }
                    );
                } catch (stockErr) {
                    await Product.findByIdAndUpdate(item.productId, {
                        $inc: { stock: -item.quantity }
                    });
                }
            }
        }

        await Cart.findOneAndDelete({ userId });

        return res.status(200).json({ 
            success: true, 
            orderId: order ? order._id : null,
            message: 'Payment verified and order placed successfully!' 
        });

    } catch (error) {
        console.error("Payment Verification Error:", error);
        return res.status(500).json({ 
            success: false, 
            message: 'Server error verifying your transaction.' 
        });
    }
};

// ─── LOAD USER ORDERS ─────────────────────────────────────────────────────────
exports.loadUserOrders = async (req, res) => {
    try {
        const userId = req.user._id;
        const orders = await Order.find({ userId })
            .populate('items.productId')
            .sort({ createdAt: -1 })
            .lean();

        res.render('user/orders', { orders, user: req.user });
    } catch (error) {
        console.error("Error loading user orders:", error);
        res.status(500).send("Server Error loading your orders.");
    }
};

// ─── LOAD ORDER DETAILS ───────────────────────────────────────────────────────
exports.loadOrderDetails = async (req, res) => {
    try {
        const orderId = req.params.id;
        const order = await Order.findOne({ _id: orderId, userId: req.user._id })
            .populate('items.productId')
            .lean();

        if (!order) {
            return res.redirect('/orders');
        }

        res.render('user/orderDetails', { order, user: req.user });
    } catch (error) {
        console.error("Error loading order details view:", error);
        res.status(500).redirect('/orders');
    }
};

// ─── LOAD RETURN ORDER PAGE ───────────────────────────────────────────────────
exports.loadReturnOrder = async (req, res) => {
    try {
        const orderId = req.params.id;
        const order = await Order.findOne({ _id: orderId, userId: req.user._id })
            .populate('items.productId')
            .lean();

        if (!order) {
            return res.redirect('/orders');
        }

        res.render('user/returnOrder', { order, user: req.user });
    } catch (error) {
        console.error("Error loading return order page:", error);
        res.status(500).redirect('/orders');
    }
};

// ─── PROCESS RETURN ORDER REQUEST ─────────────────────────────────────────────
exports.processReturnOrder = async (req, res) => {
    try {
        const orderId = req.params.id;
        const { return_reason, additional_comments, pickup_address, pickup_date, refund_mode } = req.body;

        const order = await Order.findOne({ _id: orderId, userId: req.user._id });
        if (!order) {
            return res.status(404).redirect('/orders');
        }

        order.orderStatus = 'Return Requested';
        order.returnDetails = {
            reason: return_reason,
            comments: additional_comments || '',
            pickupAddress: pickup_address,
            pickupDate: pickup_date ? new Date(pickup_date) : new Date(),
            refundMode: refund_mode
        };

        await order.save();
        res.redirect(`/orders/return-success/${orderId}`);
    } catch (error) {
        console.error("Error processing return order:", error);
        res.status(500).redirect(`/orders/${req.params.id}`);
    }
};

// ─── LOAD RETURN CONFIRMATION ─────────────────────────────────────────────────
exports.loadReturnConfirmation = async (req, res) => {
    try {
        const orderId = req.params.id;
        const order = await Order.findOne({ _id: orderId, userId: req.user._id })
            .populate('items.productId')
            .lean();

        if (!order) {
            return res.redirect('/orders');
        }

        res.render('user/returnConfirmation', { order, user: req.user });
    } catch (error) {
        console.error("Error loading return confirmation:", error);
        res.status(500).redirect('/orders');
    }
};

// ─── LOAD RETURN DETAILS ──────────────────────────────────────────────────────
exports.loadReturnDetails = async (req, res) => {
    try {
        const orderId = req.params.id;
        const order = await Order.findOne({ _id: orderId, userId: req.user._id })
            .populate('items.productId')
            .lean();

        if (!order) {
            return res.redirect('/orders');
        }

        res.render('user/returnDetails', { order, user: req.user });
    } catch (error) {
        console.error("Error loading return details:", error);
        res.status(500).redirect('/orders');
    }
};

// ─── LOAD ORDER SUCCESS ───────────────────────────────────────────────────────
exports.loadOrderSuccess = async (req, res) => {
    try {
        const orderId = req.params.id;
        const order = await Order.findOne({ _id: orderId, userId: req.user._id })
            .populate('items.productId')
            .lean();

        if (!order) {
            return res.redirect('/orders');
        }

        res.render('user/orderSuccess', { order });
    } catch (error) {
        console.error("Error loading order success view:", error);
        res.status(500).redirect('/orders');
    }
};

// ─── LOAD ORDER FAILED ────────────────────────────────────────────────────────
exports.loadOrderFailed = async (req, res) => {
    try {
        const orderId = req.params.id;
        const order = await Order.findOne({ _id: orderId, userId: req.user._id })
            .populate('items.productId');

        if (!order) {
            return res.redirect('/checkout');
        }

        if (order.paymentStatus === 'Pending' && order.paymentMethod === 'Razorpay') {
            order.paymentStatus = 'Failed';
            await order.save();
        }

        res.render('user/orderFailed', { order });
    } catch (error) {
        console.error("Error loading order failed view:", error);
        res.status(500).redirect('/checkout');
    }
};