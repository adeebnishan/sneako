module.exports = (req, res, next) => {
    // If the user is already logged in, they shouldn't be on guest pages (login/signup)
    // Kick them back to the home page or profile
    if (req.isAuthenticated && req.isAuthenticated()) {
        return res.redirect('/home'); 
    }
    
    // If they are NOT logged in, let them through to the page normally
    next();
};