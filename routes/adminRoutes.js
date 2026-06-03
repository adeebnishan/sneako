const express = require('express');
const router  = express.Router();
const adminController = require('../controllers/adminController');
const adminAuth = require('../middleware/adminAuth');

// --- 1. ADMIN LOGIN ---
router.get('/login', (req, res) => {
    if (req.session.admin) return res.redirect('/admin/dashboard');
    res.render('admin/login');
});
router.post('/login', adminController.verifyAdmin);

// --- 2. DASHBOARD ---
router.get('/dashboard', adminAuth, adminController.loadDashboard);

// --- 3. CUSTOMER MANAGEMENT ---
router.get('/users',           adminAuth, adminController.loadUsers);
router.get('/users/view/:id',  adminAuth, adminController.viewUser);

// Block/Unblock — PATCH request from the button in viewUser.ejs
router.patch('/users/toggle/:id', adminAuth, adminController.toggleUserStatus);

// --- 4. LOGOUT ---
router.get('/logout', adminController.adminLogout);

module.exports = router;