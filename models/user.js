const mongoose = require("mongoose");
const passportLocalMongoose = require("passport-local-mongoose").default;

const UserSchema = new mongoose.Schema({
    username: { type: String, unique: true, required: true },
    // Not schema-required so accounts created before email existed can still log in
    email: { type: String, unique: true, sparse: true, lowercase: true, trim: true, maxlength: 254 },
    resetPasswordToken: String,   // sha256 of the emailed token
    resetPasswordExpires: Date,
    sessionVersion: { type: Number, default: 0 }   // bumped on password reset to sign out other sessions
});

UserSchema.plugin(passportLocalMongoose);

module.exports = mongoose.model("User", UserSchema);
