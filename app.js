require('dotenv').config();
const express = require('express');
const path = require('path');
const session = require('express-session');
const passport = require('passport');
const connectDB = require('./config/db');
require('./config/passport');

// --- IMPORT ROUTES ---
const authRoutes = require('./routes/user/authRoutes');    
const adminRoutes = require('./routes/admin/adminRoutes'); 

const app = express();

// 1. Database Connection
connectDB();


// 2. Settings & Basic Middleware
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// 3. Session Setup 
app.use(session({
    secret: process.env.SESSION_SECRET || 'sneako_secret',
    resave: false,
    saveUninitialized: false,
    cookie: { 
        maxAge: 24 * 60 * 60 * 1000,
        httpOnly: true 
    }
}));




// 4. Passport Setup
app.use(passport.initialize());
app.use(passport.session());

// 5. Secure Route Bouncer (Moved below Passport so sessions are tracked perfectly)
app.use((req, res, next) => {
    // Force browser to fetch live data from server every single time they click back/forward
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    
    // Pass user variable globally to all templates to prevent undefined EJS render crashes
    res.locals.user = req.user || null;
    next();
});

// 6. Use Modular Routes
app.use('/', authRoutes);        
app.use('/admin', adminRoutes); 

// 7. Global Error Handling
app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).send('Something went wrong on the server!');
});










// 8. Server Port
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`🚀 SNEAKO server is alive!`);
    console.log(`🔗 User Side: http://localhost:${PORT}/signup`);
    console.log(`🔗 Admin Side: http://localhost:${PORT}/admin/login`);
});










