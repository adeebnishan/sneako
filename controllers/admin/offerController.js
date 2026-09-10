const Offer = require('../../models/offerModel');
const Category = require('../../models/categoryModel');
const Product = require('../../models/productModel');

// ─── LOAD OFFERS LIST ─────────────────────────────────────────────────────────
exports.loadOffers = async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = 6;
        const search = req.query.search ? req.query.search.trim() : '';

        let query = { isDeleted: false };
        if (search) {
            query.title = { $regex: search, $options: 'i' };
        }

        const totalOffers = await Offer.countDocuments(query);
        const totalPages = Math.ceil(totalOffers / limit) || 1;

        const offers = await Offer.find(query)
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .lean();

        const now = new Date();
        const computedOffers = offers.map(o => {
            let status = 'Active';
            let badgeClass = 'bg-[#d1b090] text-white';

            if (!o.isActive) {
                status = 'Disabled';
                badgeClass = 'bg-stone-300 text-stone-700';
            } else if (now < new Date(o.startDate)) {
                status = 'Upcoming';
                badgeClass = 'bg-[#eedbc5] text-[#735334]';
            } else if (now > new Date(o.endDate)) {
                status = 'Expired';
                badgeClass = 'bg-[#e4baba] text-[#703030]';
            }

            return {
                ...o,
                computedStatus: status,
                badgeClass
            };
        });

        const categories = await Category.find({ isDeleted: false }).lean();
        const products = await Product.find({ isDeleted: false }).select('name').lean();

        res.render('admin/offers', {
            offers: computedOffers,
            categories,
            products,
            currentPage: page,
            totalPages,
            search
        });
    } catch (error) {
        console.error("Error loading offers:", error);
        res.status(500).send("Server Error loading offers.");
    }
};

// ─── CREATE OFFER ─────────────────────────────────────────────────────────────
exports.addOffer = async (req, res) => {
    try {
        const {
            title,
            discountType,
            discountValue,
            startDate,
            endDate,
            offerType,
            targetCategory,
            targetProduct,
            targetAudience,
            status
        } = req.body;

        await Offer.create({
            title: title.trim(),
            discountType: discountType || 'Percentage',
            discountValue: Number(discountValue),
            startDate: new Date(startDate),
            endDate: new Date(endDate),
            offerType: offerType || 'All product',
            targetCategory: targetCategory || null,
            targetProduct: targetProduct || null,
            targetAudience: targetAudience || 'All customers',
            isActive: status === 'on' || status === true || status === 'true'
        });

        res.redirect('/admin/offers');
    } catch (error) {
        console.error("Error creating offer:", error);
        res.status(500).redirect('/admin/offers');
    }
};

// ─── UPDATE OFFER ─────────────────────────────────────────────────────────────
exports.updateOffer = async (req, res) => {
    try {
        const { id } = req.params;
        const {
            title,
            discountType,
            discountValue,
            startDate,
            endDate,
            offerType,
            targetCategory,
            targetProduct,
            targetAudience,
            status
        } = req.body;

        await Offer.findByIdAndUpdate(id, {
            title: title.trim(),
            discountType: discountType || 'Percentage',
            discountValue: Number(discountValue),
            startDate: new Date(startDate),
            endDate: new Date(endDate),
            offerType: offerType || 'All product',
            targetCategory: targetCategory || null,
            targetProduct: targetProduct || null,
            targetAudience: targetAudience || 'All customers',
            isActive: status === 'on' || status === true || status === 'true'
        });

        res.redirect('/admin/offers');
    } catch (error) {
        console.error("Error updating offer:", error);
        res.status(500).redirect('/admin/offers');
    }
};

// ─── DELETE OFFER ─────────────────────────────────────────────────────────────
exports.deleteOffer = async (req, res) => {
    try {
        const { id } = req.params;
        await Offer.findByIdAndUpdate(id, { isDeleted: true, isActive: false });
        res.redirect('/admin/offers');
    } catch (error) {
        console.error("Error deleting offer:", error);
        res.status(500).redirect('/admin/offers');
    }
};