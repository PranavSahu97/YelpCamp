var express = require("express");
var router = express.Router();
var passport = require("passport");
var User = require("../models/user");

//Root route
router.get("/", function (req, res) {
    res.render("landing.ejs");
});


//===========
//AUTH ROUTES
//===========

//show register form
router.get("/register", function (req, res) {
    res.render("register.ejs", {page: 'register'});
});

//handle sign up logic
router.post("/register", async function (req, res, next) {
    var username = String(req.body.username || "").trim();
    var password = String(req.body.password || "");
    if (!username || username.length > 50) {
        return res.render("register.ejs", { page: 'register', error: "Username is required (max 50 characters)" });
    }
    if (password.length < 8 || password.length > 128) {
        return res.render("register.ejs", { page: 'register', error: "Password must be 8-128 characters" });
    }
    try {
        const user = await User.register(new User({ username: username }), password);
        req.login(user, function (err) {
            if (err) return next(err);
            req.flash("success", "Welcome to YelpCamp " + user.username);
            res.redirect("/campgrounds");
        });
    } catch (err) {
        if (err.name === "UserExistsError" || err.name === "ValidationError" || err.name === "MissingUsernameError") {
            return res.render("register.ejs", { page: 'register', error: err.message });
        }
        next(err);
    }
});

//show login form
router.get("/login", function (req, res) {
    res.render("login.ejs", {page: 'login'});
});


//handling login logic
router.post("/login", function (req, res, next) {
    // coerce to strings so objects/arrays can't reach the DB query
    req.body.username = String(req.body.username || "");
    req.body.password = String(req.body.password || "");
    next();
}, passport.authenticate("local", {
    successRedirect: "/campgrounds",
    failureRedirect: "/login",
    successFlash: 'Welcome To YelpCamp!',
    failureFlash: 'Incorrect username or password'
}));

//logout route
router.get("/logout", function (req, res, next) {
    req.logout(function (err) {
        if (err) return next(err);
        req.flash("success", "Logged You Out!");
        res.redirect("/campgrounds");
    });
});

module.exports = router;
