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

// ─── LOAD SHOP ────────────────────────────────────────────────────────────────
exports.loadShop = async (req, res) => {
    try {
        const { category, size, price, search, sort } = req.query;

        // Fix: Shows both new products (isListed: true) and old products (isListed: undefined)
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

        // Fix: Apply $ne logic here as well
        const product = await Product.findOne({ _id: productId, isDeleted: false, isListed: { $ne: false } })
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

// ─── ADD TO CART ──────────────────────────────────────────────────────────────
exports.addToCart = async (req, res) => {
    try {
        const { productId, size, quantity } = req.body;
        const userId   = req.user._id;
        const qtyToAdd = parseInt(quantity, 10) || 1;

        // Fix: Apply $ne logic to cart validation
        const product = await Product.findOne({ _id: productId, isDeleted: false, isListed: { $ne: false } });
        if (!product) {
            return res.redirect('/shop');
        }

        if (product.stock <= 0) {
            return res.redirect(`/product/${productId}?success=false&reason=outofstock`);
        }

        let cart = await Cart.findOne({ userId });

        if (!cart) {
            const safeQty = Math.min(qtyToAdd, product.stock, MAX_QTY_PER_ITEM);
            cart = new Cart({ userId, items: [{ productId, size, quantity: safeQty }] });
        } else {
            const existingItemIndex = cart.items.findIndex(item =>
                item.productId.toString() === productId && String(item.size) === String(size)
            );

            if (existingItemIndex > -1) {
                const currentQty = parseInt(cart.items[existingItemIndex].quantity, 10) || 0;
                cart.items[existingItemIndex].quantity = Math.min(currentQty + qtyToAdd, product.stock, MAX_QTY_PER_ITEM);
            } else {
                const safeQty = Math.min(qtyToAdd, product.stock, MAX_QTY_PER_ITEM);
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

// ─── UPDATE CART QUANTITY ─────────────────────────────────────────────────────
exports.updateCartQuantity = async (req, res) => {
    try {
        const userId             = req.user._id;
        const { itemId, action } = req.body;

        const cart = await Cart.findOne({ userId }).populate('items.productId');
        if (!cart) return res.redirect('/cart');

        const itemIndex = cart.items.findIndex(item => item._id.toString() === itemId);
        if (itemIndex > -1) {
            const item       = cart.items[itemIndex];
            const stockLimit = item.productId ? item.productId.stock : MAX_QTY_PER_ITEM;
            let   currentQty = parseInt(item.quantity, 10) || 1;

            if (action === 'increase') {
                const newQty = currentQty + 1;
                if (newQty <= stockLimit && newQty <= MAX_QTY_PER_ITEM) {
                    cart.items[itemIndex].quantity = newQty;
                }
            } else if (action === 'decrease') {
                currentQty -= 1;
                if (currentQty <= 0) {
                    cart.items.splice(itemIndex, 1);
                } else {
                    cart.items[itemIndex].quantity = currentQty;
                }
            }

            await cart.save();
        }

        res.redirect('/cart');
    } catch (error) {
        console.error("Error updating cart quantity:", error);
        res.status(500).send("Error processing item adjustment.");
    }
};

// ─── REMOVE FROM CART ─────────────────────────────────────────────────────────
exports.removeFromCart = async (req, res) => {
    try {
        const userId     = req.user._id;
        const { itemId } = req.body;
        await Cart.updateOne({ userId }, { $pull: { items: { _id: itemId } } });
        res.redirect('/cart');
    } catch (error) {
        console.error("Error removing item from cart:", error);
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

        // Fix: Strictly guard checkout access if stock is zero or changed mid-session
        for (let item of cart.items) {
            if (item.productId.stock < item.quantity || item.productId.stock <= 0) {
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

// ─── PLACE ORDER ──────────────────────────────────────────────────────────────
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

            if (item.productId.stock < item.quantity) {
                return res.status(400).json({
                    success: false,
                    message: `Sorry, only ${item.productId.stock} unit(s) of "${item.productId.name}" are available. Please update your cart.`
                });
            }

            subtotal += item.productId.price * item.quantity;
            orderItems.push({
                productId: item.productId._id,
                name:      item.productId.name,
                price:     item.productId.price,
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

        for (let item of cart.items) {
            await Product.findByIdAndUpdate(item.productId._id, { $inc: { stock: -item.quantity } });
        }
        await Cart.findOneAndDelete({ userId });

        return res.status(200).json({ success: true, method: 'COD', message: "Order placed successfully!" });

    } catch (error) {
        console.error("Order Placement Error:", error);
        res.status(500).json({ success: false, message: "A server error occurred while processing your order." });
    }
};