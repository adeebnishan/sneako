const User = require('../models/userModel');
const bcrypt = require('bcryptjs');

// --- SIGNUP LOGIC (BULLETPROOF) ---
exports.registerUser = async (req, res) => {
    try {
        let { fullName, email, password, confirmPassword, referralCode } = req.body;

        // 1. Trim whitespace 
        fullName = fullName.trim();
        email = email.trim();
        password = password.trim();

        // 2. Check for empty fields
        if (!fullName || !email || !password) {
            return res.send("Error: All fields are required. You cannot use only spaces.");
        }

        // 3. Password Strength (Must be at least 6 characters)
        if (password.length < 6) {
            return res.send("Error: Password must be at least 6 characters long.");
        }

        // 4. Check if passwords match
        if (password !== confirmPassword) {
            return res.send("Error: Passwords do not match! Please try again.");
        }

        // 5. Check if email ALREADY exists in the database
        const existingUser = await User.findOne({ email });
        if (existingUser) {
            return res.send("Error: This email is already registered. Please log in.");
        }

        // 6. If all checks pass, save them!
        const hashedPassword = await bcrypt.hash(password, 10);

        const newUser = new User({
            fullName,
            email,
            password: hashedPassword,
            referralCode
        });

        await newUser.save();
        res.send("🎉 Account created successfully! Go back and log in.");

    } catch (error) {
        console.error(error);
        res.status(500).send("Server error during signup.");
    }
};

// --- LOGIN LOGIC (BULLETPROOF) ---
exports.loginUser = async (req, res) => {
    try {
        let { email, password } = req.body;

        email = email.trim();
        password = password.trim();

        if (!email || !password) {
            return res.send("Error: Please enter both email and password.");
        }

        const user = await User.findOne({ email });
        
        if (!user) {
            return res.send("Error: User not found. Please check your email or Sign Up.");
        }

        const isMatch = await bcrypt.compare(password, user.password);
        
        if (!isMatch) {
            return res.send("Error: Incorrect password. Please try again.");
        }

        // Send them to the dashboard
        res.redirect('/home?name=' + encodeURIComponent(user.fullName));

    } catch (error) {
        console.error(error);
        res.status(500).send("Server error during login.");
    }
};