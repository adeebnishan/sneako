module.exports = (req, res, next) => {
    // Check if the admin session exists
    if (req.session.admin) {
        next(); // They are an admin, let them through
    } else {
        // Not an admin? Send them back to the admin login page
        res.redirect('/admin/login');
    }
};