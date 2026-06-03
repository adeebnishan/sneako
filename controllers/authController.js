const User = require('../models/userModel');
const bcrypt = require('bcryptjs');
const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true, 
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS 
    }
});

// --- SIGNUP LOGIC ---
exports.registerUser = async (req, res) => {
    try {
        let { fullName, email, password, confirmPassword, referralCode } = req.body;
        fullName = fullName.trim(); email = email.trim(); password = password.trim();

        if (!fullName || !email || !password) return res.render('signup', { error: "All fields are required." });

        const existingUser = await User.findOne({ email });
        if (existingUser) return res.render('signup', { error: "This email is already registered." });

        const otp = Math.floor(1000 + Math.random() * 9000).toString();
        req.session.tempUserData = { fullName, email, password, referralCode };
        req.session.otp = otp;
        req.session.otpExpiry = Date.now() + 60000; 

        await transporter.sendMail({
            from: `"SNEAKO Support" <${process.env.EMAIL_USER}>`,
            to: email,
            subject: "Verify your SNEAKO account",
            html: `<b>Your verification code is: ${otp}</b>`
        });
        res.render('otp', { email, timeLeft: 60 }); 
    } catch (error) {
        res.render('signup', { error: "Error sending OTP." });
    }
};

// --- OTP VERIFICATION ---
exports.verifyOTP = async (req, res) => {
    try {
        const { otp1, otp2, otp3, otp4 } = req.body;
        const submittedOtp = otp1 + otp2 + otp3 + otp4;
        const currentTime = Date.now();

        // GRAB EMAIL SO THE UI DOESN'T BREAK ON ERROR
        let email = "";
        if (req.session.tempUserData) email = req.session.tempUserData.email;
        else if (req.session.tempUpdateData) email = req.session.tempUpdateData.email;
        else if (req.user) email = req.user.email;

        if (submittedOtp === req.session.otp && currentTime < req.session.otpExpiry) {
            
            if (req.session.tempPasswordUpdate) {
                const hashedPassword = await bcrypt.hash(req.session.tempPasswordUpdate, 10);
                await User.findByIdAndUpdate(req.user._id, { password: hashedPassword });
                req.session.tempPasswordUpdate = null;
                req.session.otp = null;
                return res.redirect('/profile?message=Password changed successfully');
            }

            if (req.session.tempUpdateData) {
                //  Extract profileImage alongside the other data
                const { fullName, email, phone, birthday, gender, profileImage } = req.session.tempUpdateData;
                
                // Parse the date string into a Date object for MongoDB
                const parsedBirthday = birthday ? new Date(birthday) : null;
                
                await User.findByIdAndUpdate(req.user._id, { 
                    fullName, 
                    email, 
                    phone, 
                    birthday: parsedBirthday, 
                    gender,
                    profileImage //  Save the image path if it was updated
                });
                
                req.session.tempUpdateData = null;
                req.session.otp = null;
                return res.redirect('/profile?message=Email updated');
            }

            if (req.session.tempUserData) {
                const { fullName, email, password, referralCode } = req.session.tempUserData;
                const hashedPassword = await bcrypt.hash(password, 10);
                const newUser = await User.create({ fullName, email, password: hashedPassword, referralCode });
                req.session.otp = null;
                req.session.tempUserData = null;
                
                // 🔥 FIXED: Added { keepSessionInfo: true } to protect the Admin session during OTP login
                req.login(newUser, { keepSessionInfo: true }, (err) => {
                    if (err) return res.status(500).send("Login failed.");
                    return res.redirect('/home');
                });
            }
        } else {
            // CALCULATE EXACT REMAINING TIME ON WRONG OTP
            let remainingTime = 0;
            if (req.session.otpExpiry) {
                remainingTime = Math.max(0, Math.floor((req.session.otpExpiry - currentTime) / 1000));
            }
            res.render('otp', { error: "Invalid OTP", email: email, timeLeft: remainingTime });
        }
    } catch (error) {
        res.status(500).send("Error verifying OTP.");
    }
};

// --- RESEND OTP ---
exports.resendOTP = async (req, res) => {
    try {
        const target = req.session.tempUserData || req.session.tempUpdateData;
        if (!target) return res.render('signup', { error: "Session expired." });

        const email = target.email;
        const newOtp = Math.floor(1000 + Math.random() * 9000).toString();
        req.session.otp = newOtp;
        req.session.otpExpiry = Date.now() + 60000; 

        await transporter.sendMail({
            from: `"SNEAKO Support" <${process.env.EMAIL_USER}>`,
            to: email,
            subject: "Your New Verification Code",
            html: `<b>Your new code: ${newOtp}</b>`
        });
        res.render('otp', { message: "New OTP sent!", email, timeLeft: 60 });
    } catch (error) {
        res.status(500).send("Error resending OTP.");
    }
};

// --- LOGIN ---
exports.loginUser = async (req, res) => {
    try {
        let { email, password } = req.body;
        const user = await User.findOne({ email: email.trim() });
        if (!user) return res.render('login', { error: "User not found." });
        if (user.is_blocked) return res.render('login', { error: "Account suspended." });

        const isMatch = await bcrypt.compare(password.trim(), user.password);
        if (!isMatch) return res.render('login', { error: "Incorrect password." });

        req.login(user, { keepSessionInfo: true }, (err) => {
            if (err) return res.status(500).send("Session error.");
            return res.redirect('/home');
        });
    } catch (error) {
        res.status(500).send("Login error.");
    }
};

// --- VIEWS ---
exports.loadProfile = async (req, res) => {
    try {
        const user = await User.findById(req.user._id).lean();
        if (!user) return res.redirect('/login');
        res.render('profile', { user });
    } catch (error) {
        res.status(500).send("Error loading profile");
    }
};

exports.loadEditProfile = async (req, res) => {
    try {
        const user = await User.findById(req.user._id).lean();
        res.render('editProfile', { user }); 
    } catch (error) {
        res.redirect('/profile');
    }
};

// --- PROFILE ACTIONS ---
exports.updateProfile = async (req, res) => {
    try {
        const { fullName, email, phone, birthday, gender } = req.body;
        const currentUser = await User.findById(req.user._id);

        //  Handle Image Upload via Multer
        let profileImage = currentUser.profileImage; // keep the existing image by default
        if (req.file) {
            profileImage = '/uploads/profiles/' + req.file.filename; // set new path if file exists
        }

        // SECURITY: Block Google users from changing email
        if (currentUser.googleId && email !== currentUser.email) {
            return res.render('editProfile', { user: currentUser, error: "Google users cannot change their email address." });
        }

        if (email !== currentUser.email) {
            const emailExists = await User.findOne({ email });
            if (emailExists) return res.render('editProfile', { user: currentUser, error: "Email already in use." });

            const otp = Math.floor(1000 + Math.random() * 9000).toString();
            //  Add profileImage to session data so it doesn't get lost
            req.session.tempUpdateData = { fullName, email, phone, birthday, gender, profileImage };
            req.session.otp = otp;
            req.session.otpExpiry = Date.now() + 60000; 

            await transporter.sendMail({
                from: `"SNEAKO Support" <${process.env.EMAIL_USER}>`,
                to: email,
                subject: "Verify your new email address",
                html: `<b>Code: ${otp}</b>`
            });
            return res.render('otp', { email, timeLeft: 60, isUpdate: true }); 
        }

        // Parse the date string into a Date object for direct MongoDB updates
        const parsedBirthday = birthday ? new Date(birthday) : null;

        await User.findByIdAndUpdate(req.user._id, { 
            fullName, 
            phone, 
            birthday: parsedBirthday, 
            gender,
            profileImage // ✅ Save the new profile image
        });
        res.redirect('/profile?message=Updated');
    } catch (error) {
        res.status(500).send("Error updating profile");
    }
};

exports.changePassword = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        
        // SECURITY: Block Google users
        if (user.googleId) return res.status(403).send("Google users cannot change password.");

        const { currentPassword, newPassword, confirmPassword } = req.body;
        if (newPassword !== confirmPassword) {
            return res.render('editProfile', { user, error: "New passwords do not match!" });
        }

        const isMatch = await bcrypt.compare(currentPassword, user.password);
        if (!isMatch) {
            return res.render('editProfile', { user, error: "Incorrect current password!" });
        }

        const otp = Math.floor(1000 + Math.random() * 9000).toString();
        req.session.tempPasswordUpdate = newPassword;
        req.session.otp = otp;
        req.session.otpExpiry = Date.now() + 60000; 

        await transporter.sendMail({
            from: `"SNEAKO Support" <${process.env.EMAIL_USER}>`,
            to: user.email,
            subject: "Security Alert: Verify Password Change",
            html: `<b>Your verification code to change password is: ${otp}</b>`
        });
        res.render('otp', { email: user.email, timeLeft: 60, isPasswordUpdate: true });
    } catch (error) {
        res.status(500).send("Error initiating password change");
    }
}; 

// --- ADDRESS MANAGEMENT ---

//  HELPER FUNCTION FOR ADDRESS VALIDATION
const validateAddressData = (data) => {
    const nameRegex = /^[A-Za-z\s]{3,50}$/; // Only letters and spaces, 3-50 chars
    
    // Clean the phone string: remove '+91' or spaces if present before checking database constraints
    let cleanPhone = data.phone.trim().replace('+91', '').replace(/\s/g, '');
    const phoneRegex = /^[0-9]{10}$/;       // Exactly 10 digits

    const pinRegex = /^[0-9]{6}$/;          // Exactly 6 digits
    const cityStateRegex = /^[A-Za-z\s]{2,50}$/; // Only letters and spaces

    if (!nameRegex.test(data.fullName.trim())) return "Invalid Name: Only letters and spaces allowed (min 3 characters).";
    if (!phoneRegex.test(cleanPhone)) return "Invalid Phone: Core mobile number must be exactly 10 digits.";
    if (!pinRegex.test(data.pincode.trim())) return "Invalid Pincode: Must be exactly 6 digits.";
    if (!cityStateRegex.test(data.city.trim())) return "Invalid City: Only letters allowed.";
    if (!cityStateRegex.test(data.state.trim())) return "Invalid State: Only letters allowed.";
    
    return null; 
};

//  AUTO-FIXER ADDED HERE
exports.loadAddresses = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);

        if (user.addresses && user.addresses.length > 0) {
            const hasDefault = user.addresses.some(addr => addr.isDefault);
            if (!hasDefault) {
                user.addresses[0].isDefault = true;
                await user.save();
            }
        }

        const leanUser = await User.findById(req.user._id).lean();
        res.render('address', { user: req.user, addresses: leanUser.addresses || [] });
    } catch (error) {
        console.error("Address Load Error:", error);
        res.status(500).send("Error loading addresses");
    }
};

exports.loadAddAddress = async (req, res) => {
    res.render('addAddress', { user: req.user });
};

exports.addAddress = async (req, res) => {
    try {
        const { fullName, phone, email, addressLine1, addressLine2, city, state, pincode, addressType } = req.body;
        
        // BACKEND VALIDATION CHECK
        const validationError = validateAddressData(req.body);
        if (validationError) {
            return res.render('addAddress', { user: req.user, error: validationError });
        }

        const newAddress = { fullName, phone, email, addressLine1, addressLine2, city, state, pincode, addressType, isDefault: false };
        const user = await User.findById(req.user._id);
        
        if (!user.addresses || user.addresses.length === 0) newAddress.isDefault = true;
        
        user.addresses.push(newAddress);
        await user.save();
        res.redirect('/address');
    } catch (error) {
        res.status(500).send("Error saving address");
    }
};

exports.loadEditAddress = async (req, res) => {
    try {
        const user = await User.findById(req.user._id).lean();
        const address = user.addresses.find(addr => addr._id.toString() === req.params.id);
        if (!address) return res.redirect('/address');
        res.render('editAddress', { user, address });
    } catch (error) {
        res.redirect('/address');
    }
};

exports.editAddress = async (req, res) => {
    try {
        const { fullName, phone, email, addressLine1, addressLine2, city, state, pincode, addressType } = req.body;
        
        // BACKEND VALIDATION CHECK
        const validationError = validateAddressData(req.body);
        if (validationError) {
            const user = await User.findById(req.user._id).lean();
            const address = user.addresses.find(addr => addr._id.toString() === req.params.id);
            return res.render('editAddress', { user, address, error: validationError });
        }

        await User.findOneAndUpdate(
            { _id: req.user._id, "addresses._id": req.params.id },
            { $set: { "addresses.$": { fullName, phone, email, addressLine1, addressLine2, city, state, pincode, addressType, _id: req.params.id } } }
        );
        res.redirect('/address');
    } catch (error) {
        res.status(500).send("Error updating address");
    }
};

// Auto-assign next address to default if the default address is deleted
exports.deleteAddress = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        
        // Find the address being deleted to see if it was the default
        const addressToDelete = user.addresses.find(addr => addr._id.toString() === req.params.id);
        const isDeletingDefault = addressToDelete ? addressToDelete.isDefault : false;

        // Filter out the deleted address
        user.addresses = user.addresses.filter(addr => addr._id.toString() !== req.params.id);

        if (isDeletingDefault && user.addresses.length > 0) {
            user.addresses[0].isDefault = true;
        }

        await user.save();
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false });
    }
};