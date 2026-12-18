const express = require("express");
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const router = express.Router();
const passport = require("passport");
const User = require("../models/user");
const { sendMail } = require("../lib/mailer");

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESET_TTL_MS = 60 * 60 * 1000;

const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");

function passwordError(password) {
    return password.length < 8 || password.length > 128 ? "Password must be 8-128 characters" : null;
}

//Root route
router.get("/", function (req, res) {
    res.render("landing.ejs");
});

//===========
//AUTH ROUTES
//===========

router.get("/register", function (req, res) {
    res.render("register.ejs", { page: "register", title: "Sign up" });
});

router.post("/register", async function (req, res, next) {
    const username = String(req.body.username || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const fail = (message) => res.render("register.ejs", { page: "register", title: "Sign up", error: message, form: { username, email } });

    if (!username || username.length > 50) return fail("Username is required (max 50 characters)");
    if (!EMAIL_RE.test(email) || email.length > 254) return fail("A valid email address is required");
    const pwError = passwordError(password);
    if (pwError) return fail(pwError);

    try {
        const user = await User.register(new User({ username, email }), password);
        req.login(user, function (err) {
            if (err) return next(err);
            req.flash("success", "Welcome to YelpCamp " + user.username);
            res.redirect("/campgrounds");
        });
    } catch (err) {
        if (err.code === 11000) return fail("That username or email is already registered");
        if (["UserExistsError", "ValidationError", "MissingUsernameError"].includes(err.name)) return fail(err.message);
        next(err);
    }
});

router.get("/login", function (req, res) {
    res.render("login.ejs", { page: "login", title: "Log in" });
});

router.post("/login", function (req, res, next) {
    // coerce to strings so objects/arrays can't reach the DB query
    req.body.username = String(req.body.username || "");
    req.body.password = String(req.body.password || "");
    next();
}, passport.authenticate("local", {
    successRedirect: "/campgrounds",
    failureRedirect: "/login",
    successFlash: "Welcome To YelpCamp!",
    failureFlash: "Incorrect username or password"
}));

// POST (CSRF-protected) so a third-party page can't log users out
router.post("/logout", function (req, res, next) {
    req.logout(function (err) {
        if (err) return next(err);
        req.flash("success", "Logged You Out!");
        res.redirect("/campgrounds");
    });
});

//===================
//PASSWORD RESET
//===================

router.get("/forgot", function (req, res) {
    res.render("forgot.ejs", { title: "Forgot password" });
});

async function sendResetEmail(email) {
    const user = EMAIL_RE.test(email) ? await User.findOne({ email }) : null;
    if (!user) return;
    const token = crypto.randomBytes(32).toString("hex");
    user.resetPasswordToken = sha256(token);
    user.resetPasswordExpires = new Date(Date.now() + RESET_TTL_MS);
    await user.save();
    // Link base comes from config, never from the request Host header
    const base = (process.env.BASE_URL || "http://localhost:" + (process.env.PORT || 3000)).replace(/\/$/, "");
    await sendMail({
        to: user.email,
        subject: "Reset your YelpCamp password",
        text: "Open this link within 1 hour to choose a new password:\n\n" + base + "/reset/" + token +
            "\n\nIf you didn't ask for this, ignore this email."
    });
}

router.post("/forgot", function (req, res) {
    const email = String(req.body.email || "").trim().toLowerCase();
    // Lookup, token and email all happen in the background so the response and its timing
    // are identical whether or not the account exists (no user enumeration).
    sendResetEmail(email).catch((err) => console.error("password reset email failed:", err.message));
    req.flash("success", "If that email is registered, a reset link has been sent.");
    res.redirect("/login");
});

function findByResetToken(token) {
    return User.findOne({
        resetPasswordToken: sha256(String(token)),
        resetPasswordExpires: mongoose.trusted({ $gt: new Date() })
    });
}

router.get("/reset/:token", async function (req, res) {
    if (!(await findByResetToken(req.params.token))) {
        req.flash("error", "That reset link is invalid or has expired");
        return res.redirect("/forgot");
    }
    res.render("reset.ejs", { token: req.params.token, title: "Reset password" });
});

router.post("/reset/:token", async function (req, res) {
    const user = await findByResetToken(req.params.token);
    if (!user) {
        req.flash("error", "That reset link is invalid or has expired");
        return res.redirect("/forgot");
    }
    const password = String(req.body.password || "");
    const pwError = passwordError(password);
    if (pwError) {
        return res.render("reset.ejs", { token: req.params.token, title: "Reset password", error: pwError });
    }
    await user.setPassword(password);
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;
    user.sessionVersion = (user.sessionVersion || 0) + 1;   // sign out every existing session
    await user.save();
    req.flash("success", "Password updated. You can log in now.");
    res.redirect("/login");
});

module.exports = router;
