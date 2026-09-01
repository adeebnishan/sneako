const fs   = require('fs');
const path = require('path');
const Product  = require('../../models/productModel');
const Category = require('../../models/categoryModel');

// --- 1. LOAD PRODUCTS LIST ---
exports.loadProducts = async (req, res) => {
    try {
        let page  = parseInt(req.query.page) || 1;
        let limit = 5;
        let skip  = (page - 1) * limit;

        const { category, priceRange, status, success, error } = req.query;

        let query     = { isDeleted: false };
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
            if (status === 'In Stock')          query.stock = { $gt: 0 };
            else if (status === 'Out of Stock') query.stock = { $lte: 0 };
            urlParams.push(`status=${encodeURIComponent(status)}`);
        }

        const filterQueryString = urlParams.length > 0 ? '&' + urlParams.join('&') : '';
        const totalProducts     = await Product.countDocuments(query);
        const totalPages        = Math.ceil(totalProducts / limit);

        if (page > totalPages && totalPages > 0) {
            page = totalPages;
            skip = (page - 1) * limit;
        }

        const products   = await Product.find(query).populate('category').sort({ createdAt: -1 }).skip(skip).limit(limit).lean();
        const categories = await Category.find({ isDeleted: false }).lean();

        res.render('admin/products', {
            products, categories,
            currentPage: page, totalPages,
            filterQueryString,
            successMessage: success || null,
            errorMessage:   error   || null,
            currentFilters: { category: category || '', priceRange: priceRange || '', status: status || '' }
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
        res.render('admin/addProduct', { categories, error: null, formData: {} });
    } catch (error) {
        console.error("Error loading add product page:", error);
        res.status(500).send("Server Error");
    }
};

// --- 3. ADD NEW PRODUCT ---
exports.addProduct = async (req, res) => {
    const categories = await Category.find({ isDeleted: false }).lean();
    try {
        const { name, description, price, category, variantSizes, variantStocks, variantPrices } = req.body;

        if (!name || !name.trim() || !description || !description.trim() || !category || !price) {
            return res.status(400).render('admin/addProduct', {
                error: 'Please fill in all required fields (Name, Description, Category, and Base Price).',
                categories, formData: req.body
            });
        }

        if (parseFloat(price) < 0) {
            return res.status(400).render('admin/addProduct', {
                error: 'Price cannot be negative.',
                categories, formData: req.body
            });
        }

        let imageArray = [];
        if (req.files && req.files.length > 0) {
            imageArray = req.files.map(file => file.filename);
        }

        if (imageArray.length < 3) {
            imageArray.forEach(filename => {
                const filePath = path.join(__dirname, '../../public/uploads/products', filename);
                fs.unlink(filePath, () => {});
            });
            return res.status(400).render('admin/addProduct', {
                error: 'Minimum 3 images are required to create a product.',
                categories, formData: req.body
            });
        }

        let variants             = [];
        let totalCalculatedStock = 0;
        let sizeArray            = [];
        let lowestVariantPrice   = parseFloat(price);

        if (variantSizes && variantStocks && variantPrices) {
            const vSizes  = Array.isArray(variantSizes)  ? variantSizes  : [variantSizes];
            const vStocks = Array.isArray(variantStocks) ? variantStocks : [variantStocks];
            const vPrices = Array.isArray(variantPrices) ? variantPrices : [variantPrices];

            vSizes.forEach((sz, index) => {
                const sVal     = Number(sz);
                const stockVal = Math.max(0, parseInt(vStocks[index], 10) || 0);
                const priceVal = Math.max(0, parseFloat(vPrices[index]) || parseFloat(price));
                if (sVal) {
                    variants.push({ size: sVal, stock: stockVal, price: priceVal });
                    sizeArray.push(sVal);
                    totalCalculatedStock += stockVal;
                }
            });

            if (variants.length > 0) {
                lowestVariantPrice = Math.min(...variants.map(v => v.price));
            }
        }

        const newProduct = new Product({
            name: name.trim(),
            description: description.trim(),
            price: lowestVariantPrice,
            stock: totalCalculatedStock,
            category,
            sizes:     sizeArray,
            variants:  variants,
            images:    imageArray,
            isDeleted: false,
            isListed:  true
        });

        await newProduct.save();
        res.redirect('/admin/products?success=Product+created+successfully');

    } catch (error) {
        console.error("Error adding product:", error);
        res.render('admin/addProduct', {
            error: error.message || 'Failed to add product. Please verify your inputs.',
            categories, formData: req.body
        });
    }
};

// --- 4. LOAD EDIT PRODUCT PAGE ---
exports.loadEditProduct = async (req, res) => {
    try {
        const product    = await Product.findById(req.params.id).lean();
        if (!product) return res.status(404).send("Product not found");

        const categories = await Category.find({ isDeleted: false }).lean();
        res.render('admin/editProduct', { product, categories, error: null });
    } catch (error) {
        console.error("Error loading edit product page:", error);
        res.status(500).send("Server Error");
    }
};

// --- 5. UPDATE EXISTING PRODUCT ---
exports.editProduct = async (req, res) => {
    try {
        const productId = req.params.id;
        const { name, description, price, category, removedImages, variantSizes, variantStocks, variantPrices } = req.body;

        const currentProduct = await Product.findById(productId);
        if (!currentProduct) return res.status(404).send("Product not found");

        let updatedImages = [...currentProduct.images];
        if (removedImages) {
            let imagesToDelete = [];
            try {
                if (typeof removedImages === 'string') {
                    imagesToDelete = removedImages.trim().startsWith('[') ? JSON.parse(removedImages) : [removedImages];
                } else if (Array.isArray(removedImages)) {
                    imagesToDelete = removedImages;
                }
                if (imagesToDelete.length > 0) {
                    updatedImages = updatedImages.filter(img => !imagesToDelete.includes(img));
                    imagesToDelete.forEach(filename => {
                        if (!filename) return;
                        const filePath = path.join(__dirname, '../../public/uploads/products', filename);
                        fs.unlink(filePath, err => { if (err) console.error(`Disk cleanup skipped for ${filename}:`, err.message); });
                    });
                }
            } catch (parseError) {
                console.error("Error processing removedImages:", parseError);
            }
        }
        if (req.files && req.files.length > 0) {
            updatedImages = [...updatedImages, ...req.files.map(f => f.filename)];
        }

        if (updatedImages.length < 3) {
            const categories = await Category.find({ isDeleted: false }).lean();
            const product    = await Product.findById(productId).lean();
            return res.status(400).render('admin/editProduct', {
                error: 'Product must have at least 3 images.',
                product: { ...product, ...req.body },
                categories
            });
        }

        let variants             = [];
        let totalCalculatedStock = 0;
        let sizeArray            = [];
        let lowestVariantPrice   = parseFloat(price) || currentProduct.price;

        if (variantSizes && variantStocks && variantPrices) {
            const vSizes  = Array.isArray(variantSizes)  ? variantSizes  : [variantSizes];
            const vStocks = Array.isArray(variantStocks) ? variantStocks : [variantStocks];
            const vPrices = Array.isArray(variantPrices) ? variantPrices : [variantPrices];

            vSizes.forEach((sz, index) => {
                const sVal     = Number(sz);
                const stockVal = Math.max(0, parseInt(vStocks[index], 10) || 0);
                const priceVal = Math.max(0, parseFloat(vPrices[index]) || parseFloat(price));
                if (sVal) {
                    variants.push({ size: sVal, stock: stockVal, price: priceVal });
                    sizeArray.push(sVal);
                    totalCalculatedStock += stockVal;
                }
            });

            if (variants.length > 0) {
                lowestVariantPrice = Math.min(...variants.map(v => v.price));
            }
        }

        currentProduct.name        = name.trim();
        currentProduct.description = description.trim();
        currentProduct.price       = lowestVariantPrice;
        currentProduct.stock       = totalCalculatedStock;
        currentProduct.category    = category;
        currentProduct.images      = updatedImages;
        currentProduct.sizes       = sizeArray;
        currentProduct.variants    = variants;

        await currentProduct.save();
        res.redirect('/admin/products?success=Product+updated+successfully');

    } catch (error) {
        console.error("Error updating product:", error);
        const categories = await Category.find({ isDeleted: false }).lean();
        const product    = await Product.findById(req.params.id).lean();
        res.render('admin/editProduct', {
            error: error.message || 'Failed to update product details.',
            product, categories
        });
    }
};

// --- 6. SOFT-DELETE PRODUCT ---
exports.deleteProduct = async (req, res) => {
    try {
        const updatedProduct = await Product.findByIdAndUpdate(
            req.params.id, { isDeleted: true }, { new: true }
        );
        if (!updatedProduct) return res.status(404).json({ message: "Product not found" });
        res.status(200).json({ message: "Product deleted successfully" });
    } catch (error) {
        console.error("Error deleting product:", error);
        res.status(500).json({ message: "Internal Server Error" });
    }
};

// --- 7. TOGGLE PRODUCT LISTING ---
exports.toggleListing = async (req, res) => {
    try {
        const product = await Product.findById(req.params.id);
        if (!product) return res.status(404).json({ message: "Product not found" });

        product.isListed = !product.isListed;
        await product.save();

        res.status(200).json({ message: `Product successfully ${product.isListed ? 'listed' : 'blocked'}.` });
    } catch (error) {
        console.error("Error toggling product listing:", error);
        res.status(500).json({ message: "Internal Server Error" });
    }
};