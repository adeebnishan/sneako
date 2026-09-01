const User = require('../../models/userModel');
const bcrypt = require('bcryptjs');

// --- 1. ADMIN LOGIN ---
exports.verifyAdmin = async (req, res) => {
    try {
        const { email, password } = req.body;
        const admin = await User.findOne({ email, isAdmin: true });

        if (admin && await bcrypt.compare(password, admin.password)) {
            // Assigns the admin to their specific "seat" in the session
            req.session.admin = admin._id;
            res.redirect('/admin/dashboard');
        } else {
            res.render('admin/login', { error: "Invalid Admin Credentials" });
        }
    } catch (error) {
        console.error("Login error:", error);
        res.status(500).send("Server Error during login");
    }
};

// --- 2. ADMIN DASHBOARD ---
exports.loadDashboard = async (req, res) => {
    try {
        const stats = {
            totalSales: "₹ 1,25,000",
            totalOrders: 320,
            totalCustomers: 215,
            revenueGrowth: "₹ 78,500"
        };
        res.render('admin/dashboard', { stats });
    } catch (error) {
        console.error("Dashboard error:", error);
        res.status(500).send("Error loading dashboard");
    }
};

// --- 3. USER MANAGEMENT (Search, Pagination, Sort) ---
exports.loadUsers = async (req, res) => {
    try {
        let page  = parseInt(req.query.page) || 1;
        let limit = 5;
        let skip  = (page - 1) * limit;
        let search = req.query.search || "";

        const query = {
            isAdmin: { $ne: true },
            $or: [
                { fullName: { $regex: search, $options: 'i' } },
                { email:    { $regex: search, $options: 'i' } }
            ]
        };

        const totalUsers = await User.countDocuments(query);
        const users = await User.find(query)
            .sort({createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean();

        res.render('admin/users', {
            users,
            currentPage: page,
            totalPages:  Math.ceil(totalUsers / limit),
            searchQuery: search
        });
    } catch (error) {
        console.error("Error loading users:", error);
        res.status(500).send("Error loading user list");
    }
};







// --- 4. VIEW SINGLE USER DETAILS ---
exports.viewUser = async (req, res) => {
    try {
        const userId = req.params.id;

        // Validate ID format first — prevents CastError crash
        if (!userId.match(/^[0-9a-fA-F]{24}$/)) {
            return res.status(400).send("Invalid User ID");
        }

        const user = await User.findById(userId).lean();

        if (!user) {
            return res.status(404).send("User not found");
        }

        // Swap [] for real orders once you have an Order model:
        const orders = [];

        res.render('admin/viewUser', { user, orders });

    } catch (error) {
        console.error("Error fetching user details:", error);
        res.status(500).send("Something went wrong on the server!");
    }
};

// --- 5. TOGGLE BLOCK / UNBLOCK USER ---
exports.toggleUserStatus = async (req, res) => {
    try {
        const userId = req.params.id;

        // Validate ID
        if (!userId.match(/^[0-9a-fA-F]{24}$/)) {
            return res.status(400).json({ success: false, message: "Invalid User ID" });
        }

        const user = await User.findById(userId);

        if (!user) {
            return res.status(404).json({ success: false, message: "User not found" });
        }

        // Prevent blocking an admin account
        if (user.isAdmin) {
            return res.status(403).json({ success: false, message: "Cannot block an admin account" });
        }

        const newStatus = !user.is_blocked;
        await User.findByIdAndUpdate(userId, { $set: { is_blocked: newStatus } });

        res.json({ success: true, is_blocked: newStatus });

    } catch (error) {
        console.error("Status toggle error:", error);
        res.status(500).json({ success: false, message: "Server error" });
    }
};

/// --- 6. ADMIN LOGOUT ---
exports.adminLogout = (req, res) => {
    
    delete req.session.admin;
    res.redirect('/admin/login'); 
};

