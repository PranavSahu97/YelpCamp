process.env.NODE_ENV = "test";
process.env.UPLOAD_DIR = require("node:fs").mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "yelpcamp-uploads-"));
process.env.BASE_URL = "http://example.test";

const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

let mongod, app, Campground, Comment, User, mailer, storage;
const realFetch = global.fetch;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const enc = encodeURIComponent;

before(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    app = require("../app");
    Campground = require("../models/campground");
    Comment = require("../models/comment");
    User = require("../models/user");
    mailer = require("../lib/mailer");
    storage = require("../lib/storage");
    // Stub the geocoder; let every other fetch through
    global.fetch = async (url, opts) => String(url).startsWith("https://nominatim.openstreetmap.org/")
        ? { ok: true, json: async () => [{ lat: "37.5", lon: "-119.5" }] }
        : realFetch(url, opts);
});

after(async () => {
    global.fetch = realFetch;
    await mongoose.disconnect();
    await mongod.stop();
    fs.rmSync(process.env.UPLOAD_DIR, { recursive: true, force: true });
});

// The login page always renders a CSRF input for the agent's current session
async function csrf(agent) {
    const res = await agent.get("/login");
    const m = res.text.match(/name="_csrf" value="([^"]+)"/);
    assert.ok(m, "csrf token on page");
    return m[1];
}

async function post(agent, url, fields) {
    const _csrf = await csrf(agent);   // fetch first: agents snapshot cookies when the request is created
    return agent.post(url).type("form").send({ ...fields, _csrf });
}

async function until(condition) {
    for (let i = 0; i < 100 && !condition(); i++) await new Promise((r) => setTimeout(r, 20));
}

async function del(agent, url) {
    const _csrf = await csrf(agent);
    return agent.delete(url).type("form").send({ _csrf });
}

async function signupLogin(username, password) {
    const agent = request.agent(app);
    const res = await post(agent, "/login", { username, password });
    assert.strictEqual(res.headers.location, "/campgrounds");
    return agent;
}

async function signup(name) {
    const agent = request.agent(app);
    const res = await post(agent, "/register", { username: name, email: name + "@example.com", password: "password123" });
    assert.strictEqual(res.status, 302, res.text);
    return agent;
}

async function createCampground(agent, fields = {}) {
    const t = await csrf(agent);
    return agent.post("/campgrounds?_csrf=" + enc(t))
        .field("name", fields.name || "Camp")
        .field("price", fields.price || "10")
        .field("image", fields.image || "https://e.com/a.jpg")
        .field("description", "d")
        .field("location", fields.location || "");
}

test("security headers, strict CSP with no third-party scripts", async () => {
    const res = await request(app).get("/");
    assert.strictEqual(res.status, 200);
    assert.match(res.headers["content-security-policy"], /script-src 'self'(;|$)/);
    assert.strictEqual(res.headers["x-powered-by"], undefined);
    const page = await request(app).get("/campgrounds");
    assert.ok(!/https?:\/\/(?!tile)[^"' ]*\.(js|css)/.test(page.text), "no external scripts/styles");
    assert.strictEqual((await request(app).get("/vendor/bootstrap/css/bootstrap.min.css")).status, 200);
});

test("404 pages and bad ids", async () => {
    assert.strictEqual((await request(app).get("/campgrounds/not-an-id")).status, 404);
    assert.strictEqual((await request(app).get("/campgrounds/64b7f0f0f0f0f0f0f0f0f0f0")).status, 404);
    assert.strictEqual((await request(app).get("/nope")).status, 404);
});

test("CSRF: POSTs without a valid token are rejected", async () => {
    const agent = request.agent(app);
    await agent.get("/login");
    assert.strictEqual((await agent.post("/login").type("form").send({ username: "a", password: "b" })).status, 403);
    assert.strictEqual((await agent.post("/login").type("form").send({ username: "a", password: "b", _csrf: "forged" })).status, 403);
    const victim = await signup("csrfvictim");
    assert.strictEqual((await victim.post("/logout")).status, 403);
    assert.strictEqual((await victim.get("/logout")).status, 404);   // GET logout no longer exists
});

test("register, logout, login; weak password / bad email rejected", async () => {
    const anon = request.agent(app);
    const weak = await post(anon, "/register", { username: "weak", email: "weak@example.com", password: "x" });
    assert.match(weak.text, /Password must be/);
    const bad = await post(anon, "/register", { username: "weak", email: "nope", password: "password123" });
    assert.match(bad.text, /valid email/);

    const agent = await signup("alice");
    assert.strictEqual((await agent.get("/campgrounds/new")).status, 200);
    assert.strictEqual((await post(agent, "/logout", {})).status, 302);
    assert.strictEqual((await agent.get("/campgrounds/new")).status, 302);

    const dup = await post(request.agent(app), "/register", { username: "alice", email: "other@example.com", password: "password123" });
    assert.match(dup.text, /already/);

    const wrong = await post(agent, "/login", { username: "alice", password: "wrong" });
    assert.strictEqual(wrong.headers.location, "/login");
    const ok = await post(agent, "/login", { username: "alice", password: "password123" });
    assert.strictEqual(ok.headers.location, "/campgrounds");
});

test("NoSQL operator injection in login is rejected", async () => {
    await signup("bob");
    const agent = request.agent(app);
    const t = await csrf(agent);
    const res = await agent.post("/login").set("Content-Type", "application/x-www-form-urlencoded")
        .send("username[$ne]=x&password[$ne]=x&_csrf=" + enc(t));
    assert.strictEqual(res.headers.location, "/login");
});

test("campground CRUD, ownership, no mass assignment, XSS escaped, geocoding", async () => {
    const owner = await signup("owner");
    const other = await signup("other");

    assert.strictEqual((await request(app).get("/campgrounds/new")).headers.location, "/login");

    await createCampground(owner, { name: "<script>alert(1)</script>", location: "Yosemite" });
    const camp = await Campground.findOne({ "author.username": "owner" });
    assert.ok(camp);
    assert.strictEqual(camp.price, 10);
    assert.strictEqual(camp.lat, 37.5);
    assert.strictEqual(camp.lng, -119.5);

    const show = await request(app).get("/campgrounds/" + camp._id);
    assert.ok(!show.text.includes("<script>alert(1)</script>"));
    assert.match(show.text, /id="map"/);
    assert.match(show.text, /leaflet\.js/);

    await createCampground(owner, { name: "bad", image: "javascript:alert(1)" });
    assert.strictEqual(await Campground.countDocuments({ name: "bad" }), 0);

    const ot = await csrf(other);
    await other.put("/campgrounds/" + camp._id).type("form").send({ _csrf: ot, name: "hacked", price: "1", image: "https://e.com/x.jpg" });
    await other.delete("/campgrounds/" + camp._id).type("form").send({ _csrf: ot });
    assert.notStrictEqual((await Campground.findById(camp._id)).name, "hacked");

    const otherUser = await User.findOne({ username: "other" });
    const t = await csrf(owner);
    await owner.put(`/campgrounds/${camp._id}?_csrf=${enc(t)}`)
        .field("name", "renamed").field("price", "5").field("image", "https://e.com/b.jpg")
        .field("description", "z").field("location", "Yosemite").field("author[id]", String(otherUser._id));
    const updated = await Campground.findById(camp._id);
    assert.strictEqual(updated.name, "renamed");
    assert.strictEqual(updated.author.username, "owner");

    await createCampground(owner, { name: "keep" });  // sanity: another campground unaffected by deletes below
    await del(owner, "/campgrounds/" + camp._id);
    assert.strictEqual(await Campground.findById(camp._id), null);
});

test("comments: ratings, ownership, cascade delete", async () => {
    const owner = await signup("cowner");
    const other = await signup("cother");
    await createCampground(owner, { name: "Rated" });
    const camp = await Campground.findOne({ name: "Rated" });

    await post(owner, `/campgrounds/${camp._id}/comments`, { comment: { text: "great", rating: "5" } });
    await post(other, `/campgrounds/${camp._id}/comments`, { comment: { text: "ok", rating: "2" } });
    await post(other, `/campgrounds/${camp._id}/comments`, { comment: { text: "no rating" } });   // rejected
    await post(other, `/campgrounds/${camp._id}/comments`, { comment: { text: "bad", rating: "9" } });   // rejected
    let c = await Campground.findById(camp._id);
    assert.strictEqual(c.comments.length, 2);
    assert.strictEqual(c.ratingCount, 2);
    assert.strictEqual(c.ratingAvg, 3.5);

    const [first, second] = c.comments;
    const ot = await csrf(other);
    await other.delete(`/campgrounds/${camp._id}/comments/${first}`).type("form").send({ _csrf: ot });
    assert.ok(await Comment.findById(first), "non-owner cannot delete");

    await other.put(`/campgrounds/${camp._id}/comments/${second}`).type("form").send({ _csrf: ot, comment: { text: "ok", rating: "4" } });
    assert.strictEqual((await Campground.findById(camp._id)).ratingAvg, 4.5);

    await del(owner, `/campgrounds/${camp._id}/comments/${first}`);
    c = await Campground.findById(camp._id);
    assert.strictEqual(c.comments.length, 1);
    assert.strictEqual(c.ratingAvg, 4);

    await del(owner, "/campgrounds/" + camp._id);
    assert.strictEqual(await Comment.findById(second), null, "comments removed with campground");
});

test("image upload: magic-byte validation, serving, replacement and cleanup", async () => {
    const owner = await signup("uploader");
    const t = await csrf(owner);

    const fake = await owner.post("/campgrounds?_csrf=" + enc(t)).field("name", "fake").field("price", "1")
        .attach("image", Buffer.from("<script>alert(1)</script> not an image at all"), { filename: "x.png", contentType: "image/png" });
    assert.strictEqual(fake.status, 302);
    assert.strictEqual(await Campground.countDocuments({ name: "fake" }), 0);

    const good = await owner.post("/campgrounds?_csrf=" + enc(t)).field("name", "pic").field("price", "1")
        .attach("image", PNG, { filename: "evil.html", contentType: "text/html" });
    assert.strictEqual(good.status, 302);
    const camp = await Campground.findOne({ name: "pic" });
    assert.match(camp.image, /^\/uploads\/[a-f0-9]{32}\.png$/);
    const file = storage.UPLOAD_DIR + "/" + camp.image.split("/").pop();
    assert.ok(fs.existsSync(file));
    const served = await request(app).get(camp.image);
    assert.strictEqual(served.status, 200);
    assert.strictEqual(served.headers["content-type"], "image/png");
    assert.strictEqual(served.headers["x-content-type-options"], "nosniff");

    const big = await owner.post("/campgrounds?_csrf=" + enc(t)).field("name", "big").field("price", "1")
        .attach("image", Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]), "big.png");
    assert.strictEqual(big.status, 302);
    assert.strictEqual(await Campground.countDocuments({ name: "big" }), 0);

    // replacing the photo removes the old file
    await owner.put(`/campgrounds/${camp._id}?_csrf=${enc(await csrf(owner))}`)
        .field("name", "pic").field("price", "2").field("image", "https://e.com/new.jpg");
    assert.ok(!fs.existsSync(file));
    assert.strictEqual((await Campground.findById(camp._id)).image, "https://e.com/new.jpg");

    // deleting removes the file too
    await owner.post("/campgrounds?_csrf=" + enc(await csrf(owner))).field("name", "pic2").field("price", "1")
        .attach("image", PNG, "a.png");
    const camp2 = await Campground.findOne({ name: "pic2" });
    const file2 = storage.UPLOAD_DIR + "/" + camp2.image.split("/").pop();
    assert.ok(fs.existsSync(file2));
    await del(owner, "/campgrounds/" + camp2._id);
    assert.ok(!fs.existsSync(file2));
});

test("a user cannot claim or delete another user's uploaded file via the image field", async () => {
    const victim = await signup("victim");
    const attacker = await signup("attacker");
    const t = await csrf(victim);
    await victim.post("/campgrounds?_csrf=" + enc(t)).field("name", "victim camp").field("price", "1").attach("image", PNG, "a.png");
    const vCamp = await Campground.findOne({ name: "victim camp" });
    const file = storage.UPLOAD_DIR + "/" + vCamp.image.split("/").pop();
    assert.ok(fs.existsSync(file));

    // create pointing at the victim's upload: rejected (no valid image)
    await createCampground(attacker, { name: "steal", image: vCamp.image });
    assert.strictEqual(await Campground.countDocuments({ name: "steal" }), 0);

    // own campground, then update to the victim's path, then delete: victim's file must survive
    await createCampground(attacker, { name: "mine" });
    const mine = await Campground.findOne({ name: "mine" });
    await attacker.put(`/campgrounds/${mine._id}?_csrf=${enc(await csrf(attacker))}`)
        .field("name", "mine").field("price", "1").field("image", vCamp.image);
    assert.strictEqual((await Campground.findById(mine._id)).image, "https://e.com/a.jpg", "path ignored, image kept");
    await del(attacker, "/campgrounds/" + mine._id);
    assert.ok(fs.existsSync(file), "victim file intact");
});

test("storage.detectExtension recognises images by content only", () => {
    assert.strictEqual(storage.detectExtension(PNG), "png");
    assert.strictEqual(storage.detectExtension(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(20)])), "jpg");
    assert.strictEqual(storage.detectExtension(Buffer.from("GIF89a" + "x".repeat(20))), "gif");
    assert.strictEqual(storage.detectExtension(Buffer.from("RIFF1234WEBPVP8 ")), "webp");
    assert.strictEqual(storage.detectExtension(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>")), null);
});

test("pagination and search", async () => {
    await Campground.deleteMany({});
    const author = { id: new mongoose.Types.ObjectId(), username: "seed" };
    await Campground.insertMany(Array.from({ length: 15 }, (_, i) => ({
        name: (i < 3 ? "Lake " : "Hill ") + i, price: 5, image: "https://e.com/a.jpg", author,
        createdAt: new Date(Date.now() - i * 1000)
    })));
    const p1 = await request(app).get("/campgrounds");
    const p2 = await request(app).get("/campgrounds?page=2");
    const count = (r) => (r.text.match(/class="card h-100"/g) || []).length;
    assert.strictEqual(count(p1), 12);
    assert.strictEqual(count(p2), 3);
    assert.strictEqual(count(await request(app).get("/campgrounds?page=999")), 3);   // clamped
    assert.strictEqual(count(await request(app).get("/campgrounds?page=-4")), 12);
    assert.strictEqual(count(await request(app).get("/campgrounds?search=lake")), 3);
    assert.match((await request(app).get("/campgrounds?search=zzz")).text, /No campgrounds matched/);
    assert.strictEqual((await request(app).get("/campgrounds?search[]=a&page[]=1")).status, 200);
    await Campground.deleteMany({});
});

test("password reset: emailed single-use expiring link, no enumeration", async () => {
    await signup("resetme");
    const anon = request.agent(app);
    mailer.outbox.length = 0;

    const unknown = await post(anon, "/forgot", { email: "ghost@example.com" });
    const known = await post(anon, "/forgot", { email: "ResetMe@Example.com" });
    assert.strictEqual(unknown.headers.location, known.headers.location);
    await until(() => mailer.outbox.length >= 1);
    assert.strictEqual(mailer.outbox.length, 1);
    assert.strictEqual(mailer.outbox[0].to, "resetme@example.com");

    const token = mailer.outbox[0].text.match(/http:\/\/example\.test\/reset\/([a-f0-9]{64})/)[1];
    const user = await User.findOne({ username: "resetme" });
    assert.notStrictEqual(user.resetPasswordToken, token, "only a hash is stored");

    assert.strictEqual((await anon.get("/reset/" + token)).status, 200);
    assert.strictEqual((await anon.get("/reset/" + "0".repeat(64))).status, 302);
    assert.match((await post(anon, "/reset/" + token, { password: "short" })).text, /Password must be/);

    const stale = await signupLogin("resetme", "password123");   // session issued before the reset
    assert.strictEqual((await stale.get("/campgrounds/new")).status, 200);

    assert.strictEqual((await post(anon, "/reset/" + token, { password: "brand-new-pass" })).headers.location, "/login");
    assert.strictEqual((await stale.get("/campgrounds/new")).status, 302, "old sessions are signed out");
    assert.strictEqual((await post(anon, "/login", { username: "resetme", password: "password123" })).headers.location, "/login");
    assert.strictEqual((await post(anon, "/login", { username: "resetme", password: "brand-new-pass" })).headers.location, "/campgrounds");

    assert.strictEqual((await anon.get("/reset/" + token)).status, 302, "token is single-use");

    // expiry
    await post(anon, "/forgot", { email: "resetme@example.com" });
    await until(() => mailer.outbox.length >= 2);
    const token2 = mailer.outbox[1].text.match(/reset\/([a-f0-9]{64})/)[1];
    await User.updateOne({ username: "resetme" }, { resetPasswordExpires: new Date(Date.now() - 1000) });
    assert.strictEqual((await anon.get("/reset/" + token2)).status, 302, "expired token rejected");
});

test("seed script builds demo data", async () => {
    const seedDB = require("../seeds");
    const creds = await seedDB({ reset: true });
    assert.strictEqual(await Campground.countDocuments({}), 3);
    const agent = request.agent(app);
    assert.strictEqual((await post(agent, "/login", creds)).headers.location, "/campgrounds");
});
