const express = require('express');
const router = express.Router();
const adminController = require('../../controllers/admin/adminController');
const categoryController = require('../../controllers/admin/categoryController');
const adminAuth = require('../../middleware/adminAuth');
const productController = require('../../controllers/admin/productController');
const orderController = require('../../controllers/admin/orderController');
const couponController = require('../../controllers/admin/couponController');
const offerController = require('../../controllers/admin/offerController');
const upload = require('../../config/multer');

// --- 1. ADMIN LOGIN ---
router.get('/login', (req, res) => {
    if (req.session.admin) return res.redirect('/admin/dashboard');
    res.render('admin/login');
});
router.post('/login', adminController.verifyAdmin);

// --- 2. DASHBOARD ---
router.get('/dashboard', adminAuth, adminController.loadDashboard);

// --- 3. CUSTOMER MANAGEMENT ---
router.get('/users', adminAuth, adminController.loadUsers);
router.get('/users/view/:id', adminAuth, adminController.viewUser);
router.patch('/users/toggle/:id', adminAuth, adminController.toggleUserStatus);

// --- 4. CATEGORY MANAGEMENT ---
router.get('/categories', adminAuth, categoryController.loadCategories);
router.get('/categories/add', adminAuth, categoryController.loadAddCategory);
router.post('/categories/add', adminAuth, categoryController.addCategory);
router.post('/categories/edit/:id', adminAuth, categoryController.editCategory);
router.patch('/categories/delete/:id', adminAuth, categoryController.deleteCategory);

// --- 5. PRODUCT MANAGEMENT ---
router.get('/products', adminAuth, productController.loadProducts);
router.get('/products/add', adminAuth, productController.loadAddProduct);
router.post('/products/add', adminAuth, upload.array('images', 5), productController.addProduct);

// --- 6. EDIT PRODUCT ---
router.get('/products/edit/:id', adminAuth, productController.loadEditProduct);
router.post('/products/edit/:id', adminAuth, upload.array('images', 10), productController.editProduct);

// --- 7. SOFT-DELETE PRODUCT ---
router.patch('/products/delete/:id', adminAuth, productController.deleteProduct);

// --- 8. BLOCK / UNBLOCK PRODUCT ---
router.patch('/products/toggle-listing/:id', adminAuth, productController.toggleListing);

// --- 9. ORDER MANAGEMENT ---
router.get('/orders', adminAuth, orderController.loadOrders);
router.get('/orders/export-csv', adminAuth, orderController.exportOrdersCSV);
router.get('/orders/:id', adminAuth, orderController.loadOrderDetails);
router.post('/orders/update-status', adminAuth, orderController.updateOrderStatus);

// --- 10. COUPON MANAGEMENT ---
router.get('/coupons', adminAuth, couponController.loadCoupons);
router.get('/coupons/add', adminAuth, couponController.loadAddCoupon);
router.post('/coupons/add', adminAuth, couponController.addCoupon);
router.get('/coupons/edit/:id', adminAuth, couponController.loadEditCoupon);
router.post('/coupons/edit/:id', adminAuth, couponController.updateCoupon);
router.post('/coupons/delete/:id', adminAuth, couponController.deleteCoupon);

// --- 11. OFFERS MANAGEMENT ---
router.get('/offers', adminAuth, offerController.loadOffers);
router.post('/offers/add', adminAuth, offerController.addOffer);
router.post('/offers/edit/:id', adminAuth, offerController.updateOffer);
router.post('/offers/delete/:id', adminAuth, offerController.deleteOffer);

// --- 12. ADMIN SETTINGS (PROFILE) ---
router.get('/settings', adminAuth, adminController.loadSettings);
router.post('/settings', adminAuth, adminController.updateSettings);

// --- 13. LOGOUT ---
router.get('/logout', adminController.adminLogout);

module.exports = router;