const Coupon = require('../../models/couponModel');

// ─── LOAD ALL COUPONS ─────────────────────────────────────────────────────────
exports.loadCoupons = async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = 6;
        const search = req.query.search ? req.query.search.trim() : '';
        const statusFilter = req.query.status || '';

        let query = { isDeleted: false };

        if (search) {
            query.$or = [
                { name: { $regex: search, $options: 'i' } },
                { code: { $regex: search, $options: 'i' } }
            ];
        }

        const now = new Date();
        if (statusFilter === 'active') {
            query.isActive = true;
            query.validTill = { $gte: now };
        } else if (statusFilter === 'expired') {
            query.validTill = { $lt: now };
        }

        const totalCoupons = await Coupon.countDocuments(query);
        const totalPages = Math.ceil(totalCoupons / limit) || 1;

        const coupons = await Coupon.find(query)
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .lean();

        res.render('admin/coupons', {
            coupons,
            currentPage: page,
            totalPages,
            search,
            statusFilter
        });
    } catch (error) {
        console.error("Error loading coupons:", error);
        res.status(500).send("Server Error loading coupons");
    }
};

// ─── LOAD ADD COUPON PAGE ─────────────────────────────────────────────────────
exports.loadAddCoupon = async (req, res) => {
    try {
        res.render('admin/addCoupon', { error: null });
    } catch (error) {
        console.error("Error loading add coupon page:", error);
        res.status(500).redirect('/admin/coupons');
    }
};

// ─── CREATE COUPON ────────────────────────────────────────────────────────────
exports.addCoupon = async (req, res) => {
    try {
        const {
            name,
            code,
            discountType,
            discountValue,
            validFrom,
            validTill,
            minCartAmount,
            userLimit,
            maxDiscountAmount
        } = req.body;

        const cleanCode = code ? code.trim().toUpperCase() : '';

        const existingCoupon = await Coupon.findOne({ code: cleanCode, isDeleted: false });
        if (existingCoupon) {
            return res.render('admin/addCoupon', { error: 'A coupon with this code already exists.' });
        }

        if (new Date(validFrom) > new Date(validTill)) {
            return res.render('admin/addCoupon', { error: 'Valid Till date must be after Valid From date.' });
        }

        await Coupon.create({
            name: name.trim(),
            code: cleanCode,
            discountType: discountType || 'Percentage',
            discountValue: Number(discountValue),
            validFrom: new Date(validFrom),
            validTill: new Date(validTill),
            minCartAmount: Number(minCartAmount) || 0,
            userLimit: Number(userLimit) || 1,
            maxDiscountAmount: maxDiscountAmount ? Number(maxDiscountAmount) : null
        });

        res.redirect('/admin/coupons');
    } catch (error) {
        console.error("Error adding coupon:", error);
        res.render('admin/addCoupon', { error: 'Failed to create coupon. Ensure inputs are valid.' });
    }
};

// ─── LOAD EDIT COUPON PAGE ────────────────────────────────────────────────────
exports.loadEditCoupon = async (req, res) => {
    try {
        const coupon = await Coupon.findOne({ _id: req.params.id, isDeleted: false }).lean();
        if (!coupon) return res.redirect('/admin/coupons');

        res.render('admin/editCoupon', { coupon, error: null });
    } catch (error) {
        console.error("Error loading edit coupon:", error);
        res.status(500).redirect('/admin/coupons');
    }
};

// ─── UPDATE COUPON ────────────────────────────────────────────────────────────
exports.updateCoupon = async (req, res) => {
    try {
        const {
            name,
            code,
            discountType,
            discountValue,
            validFrom,
            validTill,
            minCartAmount,
            userLimit,
            maxDiscountAmount
        } = req.body;

        const cleanCode = code.trim().toUpperCase();

        const duplicate = await Coupon.findOne({
            code: cleanCode,
            _id: { $ne: req.params.id },
            isDeleted: false
        });

        if (duplicate) {
            const coupon = await Coupon.findById(req.params.id).lean();
            return res.render('admin/editCoupon', { coupon, error: 'Coupon code already taken.' });
        }

        await Coupon.findByIdAndUpdate(req.params.id, {
            name: name.trim(),
            code: cleanCode,
            discountType,
            discountValue: Number(discountValue),
            validFrom: new Date(validFrom),
            validTill: new Date(validTill),
            minCartAmount: Number(minCartAmount) || 0,
            userLimit: Number(userLimit) || 1,
            maxDiscountAmount: maxDiscountAmount ? Number(maxDiscountAmount) : null
        });

        res.redirect('/admin/coupons');
    } catch (error) {
        console.error("Error updating coupon:", error);
        res.status(500).redirect('/admin/coupons');
    }
};

// ─── DELETE COUPON ────────────────────────────────────────────────────────────
exports.deleteCoupon = async (req, res) => {
    try {
        await Coupon.findByIdAndUpdate(req.params.id, { isDeleted: true, isActive: false });
        res.redirect('/admin/coupons');
    } catch (error) {
        console.error("Error deleting coupon:", error);
        res.status(500).redirect('/admin/coupons');
    }
};