"use strict";

// Demo data: `npm run seed` (add) or `npm run seed -- --reset` (wipe campgrounds/comments first).
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const Campground = require("./models/campground");
const Comment = require("./models/comment");
const User = require("./models/user");

const lorem = "Lorem ipsum dolor sit amet, consectetur adipisicing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.";
const data = [
    { name: "Cloud's Rest", price: 25, location: "Yosemite National Park, California", image: "https://picsum.photos/seed/cloudsrest/800/500", description: lorem },
    { name: "Desert Mesa", price: 18, location: "Moab, Utah", image: "https://picsum.photos/seed/desertmesa/800/500", description: lorem },
    { name: "Canyon Floor", price: 30, location: "Grand Canyon, Arizona", image: "https://picsum.photos/seed/canyonfloor/800/500", description: lorem }
];

async function seedDB({ reset = false } = {}) {
    if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed in production");
    if (reset) {
        await Campground.deleteMany({});
        await Comment.deleteMany({});
    }
    await User.deleteOne({ username: "demo" });
    const password = crypto.randomBytes(9).toString("base64url");
    const user = await User.register(new User({ username: "demo", email: "demo@example.com" }), password);
    const author = { id: user._id, username: user.username };

    for (const seed of data) {
        const campground = await Campground.create({ ...seed, author });
        const comment = await Comment.create({ text: "This place is great, but I wish there was internet", rating: 4, author });
        campground.comments.push(comment);
        await campground.save();
        await Campground.refreshRating(campground._id);
    }
    return { username: "demo", password };
}

module.exports = seedDB;

if (require.main === module) {
    mongoose.connect(process.env.DATABASEURL || "mongodb://localhost:27017/yelp_camp_v3")
        .then(() => seedDB({ reset: process.argv.includes("--reset") }))
        .then((creds) => console.log("Seeded. Log in as %s / %s", creds.username, creds.password))
        .catch((err) => { console.error(err); process.exitCode = 1; })
        .finally(() => mongoose.disconnect());
}
