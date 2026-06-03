const User = require('../models/userModel'); 

module.exports = async (req, res, next) => {
    if (req.isAuthenticated && req.isAuthenticated()) {
        try {
            const user = await User.findById(req.user._id);

            //  Security check: Immediate kick for blocked users
            if (user && user.is_blocked) {
                console.log(`Access Denied: Blocked user ${user.email} kicked.`);
                
                
                req.logout({ keepSessionInfo: true }, (err) => {
                    return res.render('login', { error: "Your account has been suspended." });
                });
                return;
            }
            return next();
        } catch (error) {
            console.error("Middleware Error:", error);
            return res.redirect('/login');
        }
    }
    res.redirect('/login');
};