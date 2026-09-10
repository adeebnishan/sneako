const multer = require('multer');
const path = require('path');

// Configure disk storage engine
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, 'public/uploads/products'); 
    },
    filename: function (req, file, cb) {
        // Sanitize filename to prevent directory traversal or malformed names
        const cleanName = file.originalname.replace(/\s+/g, '-').replace(/[^a-zA-Z0-9.-]/g, '');
        cb(null, Date.now() + '-' + cleanName);
    }
});

// Strict file filter: Explicit MIME types & extensions
const fileFilter = (req, file, cb) => {
    const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];
    const allowedExts = /\.(jpe?g|png|webp)$/i;

    const isExtValid = allowedExts.test(path.extname(file.originalname).toLowerCase());
    const isMimeValid = allowedMimeTypes.includes(file.mimetype);

    if (isExtValid && isMimeValid) {
        return cb(null, true);
    } else {
        return cb(new Error('INVALID_FILE_TYPE: Only JPG, JPEG, PNG, and WEBP image files are allowed!'), false);
    }
};

// Setup upload parameters
const upload = multer({
    storage: storage,
    fileFilter: fileFilter,
    limits: { 
        fileSize: 5 * 1024 * 1024 // 5MB per image limit
    }
});

module.exports = upload;