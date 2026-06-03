const express = require('express');
const router = express.Router();
const passport = require('passport');

//  ADDED MULTER AND PATH FOR IMAGE UPLOADS
const multer = require('multer');
const path = require('path');

const authController = require('../controllers/authController');
const isAuth = require('../middleware/isAuth');

// --- MULTER STORAGE CONFIGURATION ---
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, 'public/uploads/profiles'); // Make sure this folder exists!
    },
    filename: function (req, file, cb) {
        // Adds a timestamp to the filename to prevent overriding images with the same name
        cb(null, Date.now() + path.extname(file.originalname)); 
    }
});
const upload = multer({ storage: storage });


// --- Profile Routes ---
router.get('/profile', isAuth, authController.loadProfile);
router.get('/profile/edit', isAuth, authController.loadEditProfile);

//  ADDED MULTER MIDDLEWARE HERE
router.post('/profile/edit', isAuth, upload.single('profileImage'), authController.updateProfile);

router.post('/profile/change-password', isAuth, authController.changePassword);

// --- Public View Routes ---
router.get('/', (req, res) => {
    if (req.isAuthenticated && req.isAuthenticated()) return res.redirect('/home');
    res.render('landing');
});

router.get('/login', (req, res) => {
    if (req.isAuthenticated && req.isAuthenticated()) return res.redirect('/home');
    res.render('login');
});

router.get('/signup', (req, res) => {
    if (req.isAuthenticated && req.isAuthenticated()) return res.redirect('/home');
    res.render('signup');
});

// Address Routes 
router.get('/address', isAuth, authController.loadAddresses);
router.get('/address/add', isAuth, authController.loadAddAddress);
router.post('/address/add', isAuth, authController.addAddress);
router.get('/address/edit/:id', isAuth, authController.loadEditAddress);
router.post('/address/edit/:id', isAuth, authController.editAddress);
router.delete('/address/delete/:id', isAuth, authController.deleteAddress);

// OTP Logic 
router.get('/otp', (req, res) => {
    if (!req.session.tempUserData) return res.redirect('/signup');
    const timeLeft = req.query.timeLeft || 60;
    res.render('otp', { email: req.session.tempUserData.email, timeLeft: timeLeft });
});

router.get('/resend-otp', authController.resendOTP);

// Auth Actions 
router.post('/signup', authController.registerUser);
router.post('/login', authController.loginUser);
router.post('/verify-otp', authController.verifyOTP);

// Google OAuth 
router.get('/auth/google', passport.authenticate('google', { scope: ['profile', 'email'] }));
router.get('/auth/google/callback', 
    
    passport.authenticate('google', { failureRedirect: '/login', keepSessionInfo: true }),
    (req, res) => res.redirect('/home')
);

// Protected Routes 
router.get('/home', isAuth, (req, res) => {
    res.render('home', { user: req.user });
});

//  Logout 
//  Use keepSessionInfo to safely log out the user without destroying the Admin session!
router.get('/logout', (req, res, next) => {
    req.logout({ keepSessionInfo: true }, (err) => {
        if (err) return next(err);
        res.redirect('/');
    });
});

module.exports = router;