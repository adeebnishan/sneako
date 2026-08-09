const User = require('../../models/userModel');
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

        if (!fullName || !email || !password) return res.render('user/signup', { error: "All fields are required." });

        const existingUser = await User.findOne({ email });
        if (existingUser) return res.render('user/signup', { error: "This email is already registered." });

        const otp = Math.floor(1000 + Math.random() * 9000).toString();
        console.log("👉 CRITICAL: CURRENT REGISTERING OTP IS:", otp);
        req.session.tempUserData = { fullName, email, password, referralCode };
        req.session.otp = otp;
        req.session.otpExpiry = Date.now() + 60000; 

        await transporter.sendMail({
            from: `"SNEAKO Support" <${process.env.EMAIL_USER}>`,
            to: email,
            subject: "Verify your SNEAKO account",
            html: `<b>Your verification code is: ${otp}</b>`
        });
        res.render('user/otp', { email, timeLeft: 60 });
    } catch (error) {
        res.render('user/signup', { error: "Error sending OTP." });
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
                const { fullName, email, phone, birthday, gender, profileImage } = req.session.tempUpdateData;
                const parsedBirthday = birthday ? new Date(birthday) : null;
                
                await User.findByIdAndUpdate(req.user._id, { 
                    fullName, 
                    email, 
                    phone, 
                    birthday: parsedBirthday, 
                    gender,
                    profileImage 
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
                
                req.login(newUser, { keepSessionInfo: true }, (err) => {
                    if (err) return res.status(500).send("Login failed.");
                    return res.redirect('/home');
                });
            }
        } else {
            let remainingTime = 0;
            if (req.session.otpExpiry) {
                remainingTime = Math.max(0, Math.floor((req.session.otpExpiry - currentTime) / 1000));
            }
            res.render('user/otp', { error: "Invalid OTP", email: email, timeLeft: remainingTime });
        }
    } catch (error) {
        res.status(500).send("Error verifying OTP.");
    }
};

// --- RESEND OTP ---
exports.resendOTP = async (req, res) => {
    try {
        const target = req.session.tempUserData || req.session.tempUpdateData;
        if (!target) return res.render('user/signup', { error: "Session expired." });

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
        res.render('user/otp', { message: "New OTP sent!", email, timeLeft: 60 });
    } catch (error) {
        res.status(500).send("Error resending OTP.");
    }
};

// --- LOGIN ---
exports.loginUser = async (req, res) => {
    try {
        let { email, password } = req.body;
        const user = await User.findOne({ email: email.trim() });

        if (!user) return res.render('user/login', { error: "User not found." });
        if (user.is_blocked) return res.render('user/login', { error: "Account suspended." });

        const isMatch = await bcrypt.compare(password.trim(), user.password);
        if (!isMatch) return res.render('user/login', { error: "Incorrect password." });
        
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
        res.render('user/profile', { user });
    } catch (error) {
        res.status(500).send("Error loading profile");
    }
};

exports.loadEditProfile = async (req, res) => {
    try {
        const user = await User.findById(req.user._id).lean();
        res.render('user/editProfile', { user }); 
    } catch (error) {
        res.redirect('/profile');
    }
};

// --- PROFILE ACTIONS ---
exports.updateProfile = async (req, res) => {
    try {
        const { fullName, email, phone, birthday, gender } = req.body;
        const currentUser = await User.findById(req.user._id);

        let profileImage = currentUser.profileImage; 
        if (req.file) {
            profileImage = '/uploads/profiles/' + req.file.filename; 
        }

        if (currentUser.googleId && email !== currentUser.email) {
            return res.render('user/editProfile', { user: currentUser, error: "Google users cannot change their email address." });
        }

        if (email !== currentUser.email) {
            const emailExists = await User.findOne({ email });
            if (emailExists) return res.render('user/editProfile', { user: currentUser, error: "Email already in use." });

            const otp = Math.floor(1000 + Math.random() * 9000).toString();
            req.session.tempUpdateData = { fullName, email, phone, birthday, gender, profileImage };
            req.session.otp = otp;
            req.session.otpExpiry = Date.now() + 60000; 

            await transporter.sendMail({
                from: `"SNEAKO Support" <${process.env.EMAIL_USER}>`,
                to: email,
                subject: "Verify your new email address",
                html: `<b>Code: ${otp}</b>`
            });
            return res.render('user/otp', { email, timeLeft: 60, isUpdate: true }); 
        }

        const parsedBirthday = birthday ? new Date(birthday) : null;

        await User.findByIdAndUpdate(req.user._id, { 
            fullName, 
            phone, 
            birthday: parsedBirthday, 
            gender,
            profileImage 
        });
        res.redirect('/profile?message=Updated');
    } catch (error) {
        res.status(500).send("Error updating profile");
    }
};

exports.changePassword = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        
        if (user.googleId) return res.status(403).send("Google users cannot change password.");

        const { currentPassword, newPassword, confirmPassword } = req.body;
        if (newPassword !== confirmPassword) {
            return res.render('user/editProfile', { user, error: "New passwords do not match!" });
        }

        const isMatch = await bcrypt.compare(currentPassword, user.password);
        if (!isMatch) {
            return res.render('user/editProfile', { user, error: "Incorrect current password!" });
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
        res.render('user/otp', { email: user.email, timeLeft: 60, isPasswordUpdate: true });
    } catch (error) {
        res.status(500).send("Error initiating password change");
    }
}; 

/// --- ADDRESS MANAGEMENT ---
const validateAddressData = (data) => {
    const nameRegex = /^[A-Za-z\s]{3,50}$/; 
    let cleanPhone = data.phone.trim().replace('+91', '').replace(/\s/g, '');
    const phoneRegex = /^[0-9]{10}$/; 
    const pinRegex = /^[0-9]{6}$/; 
    const cityStateRegex = /^[A-Za-z\s]{2,50}$/; 

    if (!nameRegex.test(data.fullName.trim())) return "Invalid Name: Only letters and spaces allowed (min 3 characters).";
    if (!phoneRegex.test(cleanPhone)) return "Invalid Phone: Core mobile number must be exactly 10 digits.";
    if (!pinRegex.test(data.pincode.trim())) return "Invalid Pincode: Must be exactly 6 digits.";
    if (!cityStateRegex.test(data.city.trim())) return "Invalid City: Only letters allowed.";
    if (!cityStateRegex.test(data.state.trim())) return "Invalid State: Only letters allowed.";
    
    return null; 
};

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
        
        res.render('user/address', { user: req.user, addresses: leanUser.addresses || [] });
    } catch (error) {
        console.error("Address Load Error:", error);
        res.status(500).send("Error loading addresses");
    }
};

exports.loadAddAddress = async (req, res) => {
    res.render('user/addAddress', { user: req.user });
};

exports.addAddress = async (req, res) => {
    try {
        const { fullName, phone, email, addressLine1, addressLine2, city, state, pincode, addressType } = req.body;
        
        const validationError = validateAddressData(req.body);
        if (validationError) {
            
            return res.render('user/addAddress', { user: req.user, error: validationError });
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
        // FIXED: Changed 'editAddress' to 'user/editAddress'
        res.render('user/editAddress', { user, address });
    } catch (error) {
        res.redirect('/address');
    }
};

exports.editAddress = async (req, res) => {
    try {
        const { fullName, phone, email, addressLine1, addressLine2, city, state, pincode, addressType } = req.body;
        
        const validationError = validateAddressData(req.body);
        if (validationError) {
            const user = await User.findById(req.user._id).lean();
            const address = user.addresses.find(addr => addr._id.toString() === req.params.id);
            // FIXED: Changed 'editAddress' to 'user/editAddress'
            return res.render('user/editAddress', { user, address, error: validationError });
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

exports.deleteAddress = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        
        const addressToDelete = user.addresses.find(addr => addr._id.toString() === req.params.id);
        const isDeletingDefault = addressToDelete ? addressToDelete.isDefault : false;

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
// --- FORGOT PASSWORD LOGIC ---
exports.loadForgotPassword = (req, res) => {
    res.render('user/forgotPassword', { error: null });
};

exports.sendForgotOTP = async (req, res) => {
    try {
        const { email } = req.body;
        const user = await User.findOne({ email: email.trim() });

        if (!user) {
            return res.render('user/forgotPassword', { error: "No account found with that email address." });
        }
        
        if (user.googleId) {
            return res.render('user/forgotPassword', { error: "Google users cannot reset password here. Please login with Google." });
        }

        const otp = Math.floor(1000 + Math.random() * 9000).toString();
        
        req.session.resetPasswordAuth = { email: user.email, otp: otp };
        req.session.otpExpiry = Date.now() + 60000;

        await transporter.sendMail({
            from: `"SNEAKO Support" <${process.env.EMAIL_USER}>`,
            to: user.email,
            subject: "SNEAKO - Password Reset Verification",
            html: `<b>Your password reset verification code is: ${otp}</b>`
        });

        res.redirect('/forgot-otp');
    } catch (error) {
        console.error("Forgot Password Error:", error);
        res.render('user/forgotPassword', { error: "Something went wrong sending the email. Try again." });
    }
};

exports.loadForgotOTP = (req, res) => {
    if (!req.session.resetPasswordAuth) return res.redirect('/forgot-password');
    
    // Calculate how much time is left on the OTP
    let remainingTime = 0;
    if (req.session.otpExpiry) {
        remainingTime = Math.max(0, Math.floor((req.session.otpExpiry - Date.now()) / 1000));
    }

    res.render('user/forgotOTP', { 
        email: req.session.resetPasswordAuth.email, 
        error: null,
        timeLeft: remainingTime 
    });
};

exports.verifyForgotOTP = (req, res) => {
    const { otp } = req.body; 
    const sessionData = req.session.resetPasswordAuth;

    if (!sessionData) return res.redirect('/forgot-password');
    const currentTime = Date.now();

    if (otp === sessionData.otp && currentTime < req.session.otpExpiry) {
        req.session.resetPasswordAuth.verified = true;
        res.redirect('/reset-password');
    } else {
        // FIXED: Dynamically calculate time remaining so the countdown timer 
        // doesn't break or reset on an invalid submission attempt!
        let remainingTime = 0;
        if (req.session.otpExpiry) {
            remainingTime = Math.max(0, Math.floor((req.session.otpExpiry - currentTime) / 1000));
        }

        res.render('user/forgotOTP', { 
            email: sessionData.email, 
            error: "Invalid or expired OTP. Please try again.",
            timeLeft: remainingTime // Added this to prevent EJS view errors
        });
    }
};

exports.loadResetPassword = (req, res) => {
    const sessionData = req.session.resetPasswordAuth;
    if (!sessionData || !sessionData.verified) return res.redirect('/forgot-password');
    res.render('user/resetPassword', { error: null });
};

exports.resetPassword = async (req, res) => {
    try {
        const { newPassword, confirmPassword } = req.body;
        const sessionData = req.session.resetPasswordAuth;

        if (!sessionData || !sessionData.verified) return res.redirect('/forgot-password');

        if (newPassword !== confirmPassword) {
            return res.render('user/resetPassword', { error: "Passwords do not match." });
        }

        const hashedPassword = await bcrypt.hash(newPassword, 10);
        await User.updateOne({ email: sessionData.email }, { $set: { password: hashedPassword } });

        delete req.session.resetPasswordAuth;
        res.redirect('/login');
    } catch (error) {
        console.error("Reset Password Error:", error);
        res.render('user/resetPassword', { error: "Failed to securely reset password." });
    }
};