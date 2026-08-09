const Category = require('../../models/categoryModel')

// --- 1. LOAD CATEGORIES LIST ---
exports.loadCategories = async (req, res) => {
    try {
        let page = parseInt(req.query.page) || 1;
        let limit = 5;
        let skip = (page - 1) * limit;
        let search = req.query.search || "";

        const query = {
            isDeleted: false,
            name: { $regex: search, $options: 'i' }
        }

        const totalCategories = await Category.countDocuments(query);
        const categories = await Category.find(query)
            .sort({createdAt:-1})
            .skip(skip)
            .limit(limit)
            .lean()

        // Handle dynamic error messages passed in URL query
        let errorMessage = null;
        if (req.query.error === 'exists') errorMessage = 'That category name already exists!';
        if (req.query.error === 'invalid') errorMessage = 'Category name must contain valid letters and cannot be empty.';
        if (req.query.error === 'failed') errorMessage = 'An error occurred while updating the category.';

        res.render('admin/categories',{
            categories,
            currentPage: page,
            totalPages: Math.ceil(totalCategories/limit),
            searchQuery: search,
            error: errorMessage 
        })

    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Server Error" });
    }
}

// --- 2. LOAD ADD CATEGORY PAGE ---
exports.loadAddCategory = async (req, res) => {
    try {
        res.render('admin/addCategory');
    } catch (error) {
        console.error("Error loading add category page:", error);
        res.status(500).send("Server Error");
    }
};

// --- 3. SAVE NEW CATEGORY (POST) ---
exports.addCategory = async (req, res) => {
    try {
        let { name, description } = req.body;

        // ✅ BACKEND VALIDATION: Trim spaces and check for actual letters
        name = name.trim();
        description = description ? description.trim() : "";

        if (!name || !/[a-zA-Z]/.test(name)) {
            return res.render('admin/addCategory', { 
                error: "Category name must contain letters and cannot be empty or purely numbers." 
            });
        }

        const existingCategory = await Category.findOne({
            name: { $regex: new RegExp(`^${name}$`, 'i') } 
        });

        if (existingCategory) {
            return res.render('admin/addCategory', { error: "Category already exists!" });
        }

        const newCategory = new Category({ name, description });
        await newCategory.save();
        res.redirect('/admin/categories');
    } catch (error) {
        console.error("Error saving category:", error);
        res.render('admin/addCategory', { error: "An error occurred while saving." });
    }
};

// --- 4. EDIT CATEGORY (POST) ---
exports.editCategory = async (req, res) => {
    try {
        const categoryId = req.params.id;
        let { name, description } = req.body;

        // BACKEND VALIDATION: Trim spaces and check for actual letters
        name = name.trim();
        description = description ? description.trim() : "";

        if (!name || !/[a-zA-Z]/.test(name)) {
            return res.redirect('/admin/categories?error=invalid');
        }

        const existingCategory = await Category.findOne({
            name: { $regex: new RegExp(`^${name}$`, 'i') },
            _id: { $ne: categoryId } 
        });

        if (existingCategory) {
            return res.redirect('/admin/categories?error=exists');
        }

        await Category.findByIdAndUpdate(categoryId, { name, description });
        res.redirect('/admin/categories');

    } catch (error) {
        console.error("Error editing category:", error);
        res.redirect('/admin/categories?error=failed');
    }
};

// --- 5. SOFT-DELETE CATEGORY (PATCH) ---
exports.deleteCategory = async (req, res) => {
    try {
        const categoryId = req.params.id;
        const updatedCategory = await Category.findByIdAndUpdate(
            categoryId,
            { isDeleted: true },
            { new: true }
        );

        if (!updatedCategory) {
            return res.status(404).json({ message: "Category not found" });
        }

        res.status(200).json({ message: "Category soft-deleted successfully" });
    } catch (error) {
        console.error("Error deleting category:", error);
        res.status(500).json({ message: "Internal Server Error" });
    }
};