const express = require('express');
const router = express.Router();
const passport = require('passport');

const multer = require('multer');
const path = require('path');

const authController = require('../../controllers/user/authController');
const isAuth = require('../../middleware/isAuth');
const shopController = require('../../controllers/user/shopController');
const wishlistController = require('../../controllers/user/wishlistController');

const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, 'public/uploads/profiles'); 
    },
    filename: function (req, file, cb) {
        cb(null, Date.now() + path.extname(file.originalname)); 
    }
});
const upload = multer({ storage: storage });

// --- Profile Routes ---
router.get('/profile', isAuth, authController.loadProfile);
router.get('/profile/edit', isAuth, authController.loadEditProfile);
router.post('/profile/edit', isAuth, upload.single('profileImage'), authController.updateProfile);
router.post('/profile/change-password', isAuth, authController.changePassword);

// --- Public View Routes ---
router.get('/', (req, res) => {
    if (req.isAuthenticated && req.isAuthenticated()) return res.redirect('/home');
    res.render('user/landing'); 
});

router.get('/login', (req, res) => {
    if (req.isAuthenticated && req.isAuthenticated()) return res.redirect('/home');
    res.render('user/login'); 
});

router.get('/signup', (req, res) => {
    if (req.isAuthenticated && req.isAuthenticated()) return res.redirect('/home');
    res.render('user/signup'); 
}); 

// Address Routes 
router.get('/address', isAuth, authController.loadAddresses);
router.get('/address/add', isAuth, authController.loadAddAddress);
router.post('/address/add', isAuth, authController.addAddress);
router.get('/address/edit/:id', isAuth, authController.loadEditAddress);
router.post('/address/edit/:id', isAuth, authController.editAddress);
router.delete('/address/delete/:id', isAuth, authController.deleteAddress);

// OTP Logic 
router.get('/otp', (req, res) => {
    if (!req.session.tempUserData) return res.redirect('/signup');
    const timeLeft = req.query.timeLeft || 60;
    res.render('user/otp', { email: req.session.tempUserData.email, timeLeft: timeLeft }); 
});

router.get('/resend-otp', authController.resendOTP);

router.get('/forgot-password', authController.loadForgotPassword);
router.post('/forgot-password', authController.sendForgotOTP);
router.get('/forgot-otp', authController.loadForgotOTP);
router.post('/verify-forgot-otp', authController.verifyForgotOTP);
router.get('/reset-password', authController.loadResetPassword);
router.post('/reset-password', authController.resetPassword);

// Auth Actions 
router.post('/signup', authController.registerUser);
router.post('/login', authController.loginUser);
router.post('/verify-otp', authController.verifyOTP);

// Google OAuth 
router.get('/auth/google', passport.authenticate('google', { scope: ['profile', 'email'] }));
router.get('/auth/google/callback', 
    passport.authenticate('google', { failureRedirect: '/login', keepSessionInfo: true }),
    (req, res) => res.redirect('/home')
);

// Protected Routes 
router.get('/home', isAuth, (req, res) => {
    res.render('user/home', { user: req.user }); 
});

router.get('/logout', (req, res, next) => {
    req.logout({ keepSessionInfo: true }, (err) => {
        if (err) return next(err);
        res.redirect('/');
    });
});

// --- SHOP NAVIGATION COLLECTION ---
router.get('/shop', shopController.loadShop);
router.get('/product/:id', shopController.loadProductDetails);
router.post('/cart/add', isAuth, shopController.addToCart);

// --- PRODUCT REVIEW HANDLING ---
router.post('/product-review-submit', isAuth, shopController.addProductReview);

// --- SHOPPING CART INTERFACE ROUTES ---
router.get('/cart', isAuth, shopController.loadCart);
router.post('/cart/update-quantity', isAuth, shopController.updateCartQuantity);
router.post('/cart/remove', isAuth, shopController.removeFromCart);

// --- WISHLIST INTERFACE ROUTES ---
router.get('/wishlist', isAuth, wishlistController.getWishlist);
router.post('/wishlist/add', isAuth, wishlistController.addToWishlist);
router.post('/wishlist/remove', isAuth, wishlistController.removeItem);
router.post('/wishlist/clear-all', isAuth, wishlistController.clearAll);

// --- CHECKOUT & ORDER PIPELINE ---
router.get('/checkout', isAuth, shopController.loadCheckout);
router.post('/checkout/apply-coupon', isAuth, shopController.applyCoupon);
router.post('/checkout/remove-coupon', isAuth, shopController.removeCoupon);
router.post('/order/place', isAuth, shopController.placeOrder);
router.post('/order/verify-payment', isAuth, shopController.verifyPayment);
router.get('/orders', isAuth, shopController.loadUserOrders);
router.get('/orders/:id', isAuth, shopController.loadOrderDetails);

// --- RETURN ORDER LIFECYCLE ROUTES ---
router.get('/orders/return/:id', isAuth, shopController.loadReturnOrder);
router.post('/orders/return/:id', isAuth, shopController.processReturnOrder);
router.get('/orders/return-success/:id', isAuth, shopController.loadReturnConfirmation);
router.get('/orders/return-details/:id', isAuth, shopController.loadReturnDetails);

// --- WALLET PIPELINE ROUTES ---
router.get('/wallet', isAuth, authController.loadWallet);
router.post('/wallet/add-funds', isAuth, authController.addWalletFunds);
router.post('/wallet/verify-funds', isAuth, authController.verifyWalletFunds);

// --- ORDER STATUS RESULT VIEWS ---
router.get('/order/success/:id', isAuth, shopController.loadOrderSuccess);
router.get('/order/failed/:id', isAuth, shopController.loadOrderFailed);

module.exports = router;