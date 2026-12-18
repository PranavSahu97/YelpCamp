var mongoose = require("mongoose");
var passportLocalMongoose = require("passport-local-mongoose").default;

var UserSchema = new mongoose.Schema({
    username: { type: String, unique: true, required: true },
    
});

UserSchema.plugin(passportLocalMongoose);

module.exports = mongoose.model("User", UserSchema);