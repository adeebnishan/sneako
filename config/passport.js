const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const User = require('../models/userModel');

passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackURL: "/auth/google/callback"
  },
  async (accessToken, refreshToken, profile, done) => {
    try {
        // Look for user by email
        let user = await User.findOne({ email: profile.emails[0].value });
        
        if (!user) {
            // If they don't exist, create them!
            user = await User.create({
                fullName: profile.displayName,
                email: profile.emails[0].value,
                password: 'google-authenticated-user', 
                googleId: profile.id // ✅ FIXED: Saving the Google ID to the database!
            });
        } else if (!user.googleId) {
            // ✅ BONUS FIX: If they signed up manually before but are using Google now, link the accounts!
            user.googleId = profile.id;
            await user.save();
        }
        
        return done(null, user);
    } catch (err) {
        return done(err, null);
    }
  }
));

passport.serializeUser((user, done) => {
    done(null, user.id);
});

passport.deserializeUser(async (id, done) => {
    try {
        const user = await User.findById(id);
        done(null, user);
    } catch (err) {
        done(err, null);
    }
});