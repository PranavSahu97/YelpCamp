"use strict";

var express = require("express"),
    app = express(),
    mongoose = require("mongoose"),
    flash = require("connect-flash"),
    methodOverride = require("method-override"),
    session = require("express-session"),
    helmet = require("helmet"),
    rateLimit = require("express-rate-limit").rateLimit,
    crypto = require("crypto"),
    passport = require("passport"),
    LocalStrategy = require("passport-local"),
    User = require("./models/user");

var commentRoutes = require("./routes/comments");
var campgroundRoutes = require("./routes/campgrounds");
var indexRoutes = require("./routes/index");

var isProd = process.env.NODE_ENV === "production";

var sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret) {
    if (isProd) {
        throw new Error("SESSION_SECRET must be set in production");
    }
    // Dev/test only: random per-process secret (sessions reset on restart)
    sessionSecret = crypto.randomBytes(32).toString("hex");
}

// Treat user-supplied query operators ($ne, $gt, ...) as plain values, not operators
mongoose.set("sanitizeFilter", true);

if (process.env.TRUST_PROXY) {
    app.set("trust proxy", process.env.TRUST_PROXY === "true" ? 1 : process.env.TRUST_PROXY);
}
app.disable("x-powered-by");

app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", "https://code.jquery.com", "https://stackpath.bootstrapcdn.com"],
            styleSrc: ["'self'", "'unsafe-inline'", "https://stackpath.bootstrapcdn.com"],
            fontSrc: ["'self'", "https://stackpath.bootstrapcdn.com"],
            imgSrc: ["'self'", "data:", "https:"],
            formAction: ["'self'"],
            frameAncestors: ["'none'"],
            objectSrc: ["'none'"]
        }
    }
}));

app.use(express.urlencoded({ extended: true, limit: "10kb" }));
app.set("view engine", "ejs");
app.use(express.static(__dirname + "/public"));
app.use(methodOverride("_method"));

app.locals.moment = require("moment");

// Passport configuration
app.use(session({
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        sameSite: "lax",
        secure: isProd,
        maxAge: 1000 * 60 * 60 * 24 * 7
    }
}));
app.use(flash());
app.use(passport.initialize());
app.use(passport.session());
passport.use(new LocalStrategy(User.authenticate()));
passport.serializeUser(User.serializeUser());
passport.deserializeUser(User.deserializeUser());

app.use(function (req, res, next) {
    res.locals.currentUser = req.user;
    res.locals.error = req.flash("error");
    res.locals.success = req.flash("success");
    next();
});

// Throttle credential endpoints (brute force)
var authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: process.env.NODE_ENV === "test" ? 1000 : 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skip: function (req) { return req.method !== "POST"; }
});
app.use(["/login", "/register"], authLimiter);

app.use(indexRoutes);
app.use("/campgrounds/:id/comments", commentRoutes);
app.use("/campgrounds", campgroundRoutes);

app.use(function (req, res) {
    res.status(404).render("error.ejs", { status: 404, message: "Page not found" });
});

app.use(function (err, req, res, next) {
    if (res.headersSent) {
        return next(err);
    }
    if (err.name !== "CastError") {
        console.error(err);
    }
    if (err.name === "CastError") {
        return res.status(404).render("error.ejs", { status: 404, message: "Not found" });
    }
    res.status(500).render("error.ejs", { status: 500, message: "Something went wrong" });
});

module.exports = app;

if (require.main === module) {
    var url = process.env.DATABASEURL || "mongodb://localhost:27017/yelp_camp_v3";
    var port = process.env.PORT || 3000;
    mongoose.connect(url).then(function () {
        app.listen(port, function () {
            console.log("Listening on Port " + port);
        });
    }).catch(function (err) {
        console.error("MongoDB connection failed:", err.message);
        process.exit(1);
    });
}
