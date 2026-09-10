const User = require('../../models/userModel');
const Order = require('../../models/orderModel');
const Product = require('../../models/productModel');
const bcrypt = require('bcryptjs');

// ─── 1. ADMIN LOGIN VERIFICATION ─────────────────────────────────────────────
exports.verifyAdmin = async (req, res) => {
    try {
        const { email, password } = req.body;
        const cleanEmail = email ? email.trim().toLowerCase() : '';
        const cleanPassword = password ? password.trim() : '';

        const admin = await User.findOne({ email: cleanEmail, isAdmin: true });
        if (!admin) {
            return res.render('admin/login', { error: 'Invalid admin credentials' });
        }

        const isMatch = await bcrypt.compare(cleanPassword, admin.password);
        if (!isMatch) {
            return res.render('admin/login', { error: 'Invalid admin credentials' });
        }

        req.session.admin = admin;
        return res.redirect('/admin/dashboard');
    } catch (err) {
        console.error("Admin Login Error:", err);
        return res.render('admin/login', { error: 'An error occurred during login' });
    }
};

// ─── 2. DASHBOARD ─────────────────────────────────────────────────────────────
exports.loadDashboard = async (req, res) => {
    try {
        // Calculate dynamic dashboard stats
        const orders = await Order.find({ orderStatus: { $ne: 'Cancelled' } }).lean();
        
        let totalSalesNumber = 0;
        orders.forEach(order => {
            totalSalesNumber += (order.totalAmount || 0);
        });

        const totalOrders = await Order.countDocuments();
        const totalProducts = await Product.countDocuments({ isDeleted: false });
        const totalCustomers = await User.countDocuments({ isAdmin: false });

        const stats = {
            totalSales: '₹' + totalSalesNumber.toLocaleString('en-IN'),
            totalOrders: totalOrders,
            totalProducts: totalProducts,
            totalCustomers: totalCustomers
        };

        const recentOrders = await Order.find()
            .populate('userId', 'fullName email')
            .sort({ createdAt: -1 })
            .limit(5)
            .lean();

        res.render('admin/dashboard', { 
            admin: req.session.admin,
            stats,
            recentOrders
        });
    } catch (err) {
        console.error("Dashboard Load Error:", err);
        res.status(500).send("Server error loading dashboard");
    }
};

// ─── 3. CUSTOMER MANAGEMENT ───────────────────────────────────────────────────
exports.loadUsers = async (req, res) => {
    try {
        const search = req.query.search ? req.query.search.trim() : '';
        let query = { isAdmin: false };

        if (search) {
            query.$or = [
                { fullName: { $regex: search, $options: 'i' } },
                { email: { $regex: search, $options: 'i' } }
            ];
        }

        const users = await User.find(query).sort({ createdAt: -1 }).lean();
        res.render('admin/users', { users, search });
    } catch (err) {
        console.error("Load Users Error:", err);
        res.status(500).send("Server error loading customers");
    }
};

exports.viewUser = async (req, res) => {
    try {
        const user = await User.findById(req.params.id).lean();
        if (!user) return res.redirect('/admin/users');
        res.render('admin/userDetails', { user });
    } catch (err) {
        console.error("View User Error:", err);
        res.redirect('/admin/users');
    }
};

exports.toggleUserStatus = async (req, res) => {
    try {
        const user = await User.findById(req.params.id);
        if (!user) return res.status(404).json({ success: false, message: 'User not found' });

        user.is_blocked = !user.is_blocked;
        await user.save();

        return res.json({ success: true, is_blocked: user.is_blocked });
    } catch (err) {
        console.error("Toggle User Status Error:", err);
        return res.status(500).json({ success: false, message: 'Server error' });
    }
};

// ─── 4. ADMIN SETTINGS (PROFILE & PASSWORD) ──────────────────────────────────
exports.loadSettings = async (req, res) => {
    try {
        const adminId = req.session.admin._id || req.session.admin.id;
        const admin = await User.findById(adminId).lean();

        res.render('admin/settings', {
            admin,
            success: req.query.success || null,
            error: req.query.error || null
        });
    } catch (error) {
        console.error("Error loading admin settings:", error);
        res.status(500).redirect('/admin/dashboard');
    }
};

exports.updateSettings = async (req, res) => {
    try {
        const adminId = req.session.admin._id || req.session.admin.id;
        const { fullName, email, password, confirmPassword } = req.body;

        const updateData = {
            fullName: fullName.trim(),
            email: email.trim().toLowerCase()
        };

        const duplicate = await User.findOne({ 
            email: updateData.email, 
            _id: { $ne: adminId } 
        });

        if (duplicate) {
            return res.redirect('/admin/settings?error=' + encodeURIComponent('Email is already in use by another account.'));
        }

        if (password && password.trim()) {
            if (password !== confirmPassword) {
                return res.redirect('/admin/settings?error=' + encodeURIComponent('Passwords do not match.'));
            }
            if (password.trim().length < 6) {
                return res.redirect('/admin/settings?error=' + encodeURIComponent('Password must be at least 6 characters long.'));
            }
            updateData.password = await bcrypt.hash(password.trim(), 10);
        }

        const updatedAdmin = await User.findByIdAndUpdate(adminId, updateData, { new: true });

        req.session.admin.fullName = updatedAdmin.fullName;
        req.session.admin.email = updatedAdmin.email;

        res.redirect('/admin/settings?success=' + encodeURIComponent('Profile details saved successfully.'));
    } catch (error) {
        console.error("Error updating admin settings:", error);
        res.redirect('/admin/settings?error=' + encodeURIComponent('Server error updating settings.'));
    }
};

// ─── 5. LOGOUT ───────────────────────────────────────────────────────────────
exports.adminLogout = (req, res) => {
    delete req.session.admin;
    res.redirect('/admin/login');
};