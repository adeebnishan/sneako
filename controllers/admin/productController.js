const fs = require('fs');
const path = require('path');
const Product = require('../../models/productModel');
const Category = require('../../models/categoryModel');

// --- 1. LOAD PRODUCTS LIST (WITH ADVANCED DYNAMIC FILTERS & PERSISTENT PAGINATION) ---
exports.loadProducts = async (req, res) => {
    try {
        let page = parseInt(req.query.page) || 1;
        let limit = 5;
        let skip = (page - 1) * limit;

        const { category, priceRange, status } = req.query;

        let query = { isDeleted: false };
        let urlParams = [];

        if (category) {
            query.category = category;
            urlParams.push(`category=${encodeURIComponent(category)}`);
        }

        if (priceRange) {
            const [min, max] = priceRange.split('-').map(Number);
            query.price = { $gte: min };
            if (max) query.price.$lte = max;
            urlParams.push(`priceRange=${encodeURIComponent(priceRange)}`);
        }

        if (status) {
            if (status === 'In Stock')      query.stock = { $gt: 0 };
            else if (status === 'Out of Stock') query.stock = { $lte: 0 };
            urlParams.push(`status=${encodeURIComponent(status)}`);
        }

        const filterQueryString = urlParams.length > 0 ? '&' + urlParams.join('&') : '';

        const totalProducts = await Product.countDocuments(query);
        const totalPages    = Math.ceil(totalProducts / limit);

        if (page > totalPages && totalPages > 0) {
            page = totalPages;
            skip = (page - 1) * limit;
        }

        const products   = await Product.find(query).populate('category').sort({ createdAt: -1 }).skip(skip).limit(limit).lean();
        const categories = await Category.find({ isDeleted: false }).lean();

        res.render('admin/products', {
            products,
            categories,
            currentPage: page,
            totalPages,
            filterQueryString,
            currentFilters: {
                category:   category   || '',
                priceRange: priceRange || '',
                status:     status     || ''
            }
        });

    } catch (error) {
        console.error("Error loading products:", error);
        res.status(500).send("Server Error");
    }
};

// --- 2. LOAD ADD PRODUCT PAGE ---
exports.loadAddProduct = async (req, res) => {
    try {
        const categories = await Category.find({ isDeleted: false }).lean();
        res.render('admin/addProduct', { categories });
    } catch (error) {
        console.error("Error loading add product page:", error);
        res.status(500).send("Server Error");
    }
};

// --- 3. ADD NEW PRODUCT (POST) ---
exports.addProduct = async (req, res) => {
    try {
        const { name, description, price, stock, category, sizes } = req.body;

        let imageArray = [];
        if (req.files && req.files.length > 0) {
            imageArray = req.files.map(file => file.filename);
        }

        let sizeArray = [];
        if (sizes) {
            sizeArray = Array.isArray(sizes) ? sizes.map(Number) : [Number(sizes)];
        }

        const newProduct = new Product({
            name,
            description,
            price:    parseFloat(price),
            stock:    parseInt(stock),
            category,
            sizes:    sizeArray,
            images:   imageArray,
            isDeleted: false
        });

        await newProduct.save();
        res.redirect('/admin/products');

    } catch (error) {
        console.error("Error adding product:", error);
        const categories = await Category.find({ isDeleted: false }).lean();
        res.render('admin/addProduct', {
            error: 'Failed to add product. Please verify your fields.',
            categories
        });
    }
};

// --- 4. LOAD EDIT PRODUCT PAGE ---
exports.loadEditProduct = async (req, res) => {
    try {
        const productId = req.params.id;
        const product   = await Product.findById(productId).lean();
        if (!product) return res.status(404).send("Product not found");

        const categories = await Category.find({ isDeleted: false }).lean();
        res.render('admin/editProduct', { product, categories });
    } catch (error) {
        console.error("Error loading edit product page:", error);
        res.status(500).send("Server Error");
    }
};

// --- 5. UPDATE EXISTING PRODUCT (POST) ---
exports.editProduct = async (req, res) => {
    try {
        const productId = req.params.id;

       

        const { name, description, price, stock, category, removedImages, sizes } = req.body;

        const currentProduct = await Product.findById(productId);
        if (!currentProduct) return res.status(404).send("Product not found");

        let updatedImages = [...currentProduct.images];

        if (removedImages) {
            let imagesToDelete = [];
            try {
                if (typeof removedImages === 'string') {
                    imagesToDelete = removedImages.trim().startsWith('[')
                        ? JSON.parse(removedImages)
                        : [removedImages];
                } else if (Array.isArray(removedImages)) {
                    imagesToDelete = removedImages;
                }

                if (imagesToDelete.length > 0) {
                    updatedImages = updatedImages.filter(img => !imagesToDelete.includes(img));
                    imagesToDelete.forEach(filename => {
                        if (!filename) return;
                        const filePath = path.join(__dirname, '../../public/uploads/products', filename);
                        fs.unlink(filePath, err => {
                            if (err) console.error(`Disk cleanup skipped for ${filename}:`, err.message);
                        });
                    });
                }
            } catch (parseError) {
                console.error("Error processing removedImages:", parseError);
            }
        }

        if (req.files && req.files.length > 0) {
            updatedImages = [...updatedImages, ...req.files.map(f => f.filename)];
        }

        let sizeArray = [];
        if (sizes) {
            sizeArray = Array.isArray(sizes) ? sizes.map(Number) : [Number(sizes)];
        }

        currentProduct.name        = name;
        currentProduct.description = description;
        currentProduct.price       = parseFloat(price);
        currentProduct.stock       = parseInt(stock);
        currentProduct.category    = category;
        currentProduct.images      = updatedImages;
        currentProduct.sizes       = sizeArray;

        await currentProduct.save();
        res.redirect('/admin/products');

    } catch (error) {
        console.error("Error updating product:", error);
        const categories = await Category.find({ isDeleted: false }).lean();
        const product    = await Product.findById(req.params.id).lean();
        res.render('admin/editProduct', {
            error: 'Failed to update product details.',
            product,
            categories
        });
    }
};

// --- 6. SOFT-DELETE PRODUCT (PATCH) --- 
exports.deleteProduct = async (req, res) => {
    try {
        const productId      = req.params.id;
        const updatedProduct = await Product.findByIdAndUpdate(
            productId,
            { isDeleted: true },
            { new: true }
        );

        if (!updatedProduct) {
            return res.status(404).json({ message: "Product not found" });
        }

        res.status(200).json({ message: "Product deleted successfully" });
    } catch (error) {
        console.error("Error deleting product:", error);
        res.status(500).json({ message: "Internal Server Error" });
    }
};

// --- 7. TOGGLE PRODUCT LISTING (PATCH) --- NEW FIX
exports.toggleListing = async (req, res) => {
    try {
        const productId = req.params.id;
        const product = await Product.findById(productId);

        if (!product) {
            return res.status(404).json({ message: "Product not found" });
        }

        // Toggle the listing status
        product.isListed = product.isListed === false ? true : false;
        await product.save();

        const actionStr = product.isListed ? 'listed' : 'blocked';
        res.status(200).json({ message: `Product successfully ${actionStr}.` });
    } catch (error) {
        console.error("Error toggling product listing:", error);
        res.status(500).json({ message: "Internal Server Error" });
    }
};