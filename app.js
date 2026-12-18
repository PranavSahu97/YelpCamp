"use strict";

const path = require("node:path");
const crypto = require("node:crypto");
const express = require("express");
const mongoose = require("mongoose");
const flash = require("connect-flash");
const methodOverride = require("method-override");
const session = require("express-session");
const { MongoStore } = require("connect-mongo");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const { csrfSync } = require("csrf-sync");
const passport = require("passport");
const LocalStrategy = require("passport-local");
const User = require("./models/user");
const storage = require("./lib/storage");

const commentRoutes = require("./routes/comments");
const campgroundRoutes = require("./routes/campgrounds");
const indexRoutes = require("./routes/index");

const app = express();
const isProd = process.env.NODE_ENV === "production";
const isTest = process.env.NODE_ENV === "test";
const dbUrl = process.env.DATABASEURL || "mongodb://localhost:27017/yelp_camp_v3";

let sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret) {
    if (isProd) {
        throw new Error("SESSION_SECRET must be set in production");
    }
    // Dev/test only: random per-process secret (sessions reset on restart)
    sessionSecret = crypto.randomBytes(32).toString("hex");
}

// Treat user-supplied query operators ($ne, $gt, ...) as plain values, not operators.
// Developer-built operators must be wrapped in mongoose.trusted().
mongoose.set("sanitizeFilter", true);

if (process.env.TRUST_PROXY) {
    app.set("trust proxy", process.env.TRUST_PROXY === "true" ? 1 : process.env.TRUST_PROXY);
}
app.disable("x-powered-by");

app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            imgSrc: ["'self'", "data:", "https:"],   // https: for user-supplied image URLs and map tiles
            fontSrc: ["'self'"],
            formAction: ["'self'"],
            frameAncestors: ["'none'"],
            objectSrc: ["'none'"]
        }
    }
}));

app.use(express.urlencoded({ extended: true, limit: "10kb" }));
app.set("view engine", "ejs");
app.use(express.static(path.join(__dirname, "public")));
app.use("/vendor/bootstrap", express.static(path.join(__dirname, "node_modules/bootstrap/dist")));
app.use("/vendor/leaflet", express.static(path.join(__dirname, "node_modules/leaflet/dist")));
app.use("/uploads", express.static(storage.UPLOAD_DIR, { maxAge: "7d", index: false, dotfiles: "ignore" }));
app.use(methodOverride("_method"));

app.locals.moment = require("moment");

app.use(session({
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    // Sessions live in MongoDB so they survive restarts and work across instances
    store: isTest ? undefined : MongoStore.create({ mongoUrl: dbUrl, ttl: 7 * 24 * 60 * 60, touchAfter: 24 * 60 * 60 }),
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
// The session carries the user's sessionVersion; a password reset bumps it, which
// invalidates every session issued before the reset.
passport.serializeUser((user, done) => done(null, { u: user.username, v: user.sessionVersion || 0 }));
passport.deserializeUser(async (data, done) => {
    try {
        const user = data && typeof data === "object" ? await User.findByUsername(String(data.u)) : null;
        done(null, user && (user.sessionVersion || 0) === data.v ? user : false);
    } catch (err) {
        done(err);
    }
});

app.use(function (req, res, next) {
    res.locals.currentUser = req.user;
    res.locals.error = req.flash("error");
    res.locals.success = req.flash("success");
    // Lazy, so pages without forms don't create a session
    res.locals.csrfToken = () => generateToken(req);
    next();
});

// CSRF: synchronizer token kept in the session. Forms send it as _csrf (body or query,
// since multipart bodies are parsed after this runs) or in an x-csrf-token header.
const { csrfSynchronisedProtection, generateToken } = csrfSync({
    getTokenFromRequest: (req) => (req.body && req.body._csrf) || req.query._csrf || req.headers["x-csrf-token"],
    errorConfig: { statusCode: 403, message: "Invalid CSRF token", code: "EBADCSRFTOKEN" }
});
app.use(csrfSynchronisedProtection);

// Throttle credential and email-sending endpoints (brute force / abuse)
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: isTest ? 1000 : 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skip: (req) => req.method !== "POST"
});
app.use(["/login", "/register", "/forgot", "/reset"], authLimiter);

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
    if (err.code === "EBADCSRFTOKEN") {
        return res.status(403).render("error.ejs", { status: 403, message: "Your session expired or the form was invalid. Go back, refresh and try again." });
    }
    if (err.name === "CastError") {
        return res.status(404).render("error.ejs", { status: 404, message: "Not found" });
    }
    console.error(err);
    res.status(500).render("error.ejs", { status: 500, message: "Something went wrong" });
});

module.exports = app;

if (require.main === module) {
    const port = process.env.PORT || 3000;
    mongoose.connect(dbUrl).then(function () {
        app.listen(port, function () {
            console.log("Listening on Port " + port);
        });
    }).catch(function (err) {
        console.error("MongoDB connection failed:", err.message);
        process.exit(1);
    });
}
