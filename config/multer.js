const multer = require('multer');
const path = require('path');

// Configure disk storage engine
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, 'public/uploads/products'); 
    },
    filename: function (req, file, cb) {
        cb(null, Date.now() + '-' + file.originalname);
    }
});

// Setup upload parameters
const upload = multer({
    storage: storage,
    limits: { fileSize: 5 * 1024 * 1024 } // Strict 5MB size limit shield per image
});

module.exports = upload;