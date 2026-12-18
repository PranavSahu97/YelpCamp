process.env.NODE_ENV = "test";
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

let mongod, app, Campground, Comment;

before(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    app = require("../app");
    Campground = require("../models/campground");
    Comment = require("../models/comment");
});

after(async () => {
    await mongoose.disconnect();
    await mongod.stop();
});

async function signup(name) {
    const agent = request.agent(app);
    const res = await agent.post("/register").type("form").send({ username: name, password: "password123" });
    assert.strictEqual(res.status, 302);
    return agent;
}

test("security headers present, no x-powered-by", async () => {
    const res = await request(app).get("/");
    assert.strictEqual(res.status, 200);
    assert.ok(res.headers["content-security-policy"]);
    assert.strictEqual(res.headers["x-powered-by"], undefined);
});

test("campground index and 404s", async () => {
    assert.strictEqual((await request(app).get("/campgrounds")).status, 200);
    assert.strictEqual((await request(app).get("/campgrounds/not-an-id")).status, 404);
    assert.strictEqual((await request(app).get("/campgrounds/64b7f0f0f0f0f0f0f0f0f0f0")).status, 404);
    assert.strictEqual((await request(app).get("/nope")).status, 404);
});

test("register, logout, login flow; weak password rejected", async () => {
    const weak = await request(app).post("/register").type("form").send({ username: "weak", password: "x" });
    assert.strictEqual(weak.status, 200);
    assert.match(weak.text, /Password must be/);

    const agent = await signup("alice");
    assert.strictEqual((await agent.get("/campgrounds/new")).status, 200);
    assert.strictEqual((await agent.get("/logout")).status, 302);
    assert.strictEqual((await agent.get("/campgrounds/new")).status, 302);

    const bad = await agent.post("/login").type("form").send({ username: "alice", password: "wrong" });
    assert.strictEqual(bad.headers.location, "/login");
    const ok = await agent.post("/login").type("form").send({ username: "alice", password: "password123" });
    assert.strictEqual(ok.headers.location, "/campgrounds");
});

test("NoSQL operator injection in login is rejected", async () => {
    await signup("bob");
    const res = await request(app).post("/login").send("username[$ne]=x&password[$ne]=x")
        .set("Content-Type", "application/x-www-form-urlencoded");
    assert.strictEqual(res.headers.location, "/login");
});

test("campground CRUD, ownership, no mass assignment, XSS escaped", async () => {
    const owner = await signup("owner");
    const other = await signup("other");

    assert.strictEqual((await request(app).post("/campgrounds").type("form")
        .send({ name: "x", price: "1", image: "https://e.com/a.jpg", description: "d" })).headers.location, "/login");

    await owner.post("/campgrounds").type("form")
        .send({ name: "<script>alert(1)</script>", price: "10", image: "https://e.com/a.jpg", description: "d" });
    const camp = await Campground.findOne({ "author.username": "owner" });
    assert.ok(camp);

    const show = await request(app).get("/campgrounds/" + camp._id);
    assert.ok(!show.text.includes("<script>alert(1)</script>"));

    // javascript: image rejected
    await owner.post("/campgrounds").type("form").send({ name: "bad", price: "1", image: "javascript:alert(1)", description: "d" });
    assert.strictEqual(await Campground.countDocuments({ name: "bad" }), 0);

    // non-owner cannot edit/delete
    await other.put("/campgrounds/" + camp._id).type("form").send({ campground: { name: "hacked" } });
    await other.delete("/campgrounds/" + camp._id);
    assert.notStrictEqual((await Campground.findById(camp._id)).name, "hacked");

    // owner update cannot reassign author
    const otherUser = await mongoose.model("User").findOne({ username: "other" });
    await owner.put("/campgrounds/" + camp._id).type("form")
        .send({ campground: { name: "renamed", price: "5", image: "https://e.com/b.jpg", description: "z", "author[id]": String(otherUser._id) } });
    const updated = await Campground.findById(camp._id);
    assert.strictEqual(updated.name, "renamed");
    assert.strictEqual(updated.author.username, "owner");

    // comments
    await owner.post(`/campgrounds/${camp._id}/comments`).type("form").send({ comment: { text: "hi" } });
    const withComment = await Campground.findById(camp._id);
    assert.strictEqual(withComment.comments.length, 1);
    const cid = withComment.comments[0];
    await other.delete(`/campgrounds/${camp._id}/comments/${cid}`);
    assert.ok(await Comment.findById(cid));
    await owner.delete(`/campgrounds/${camp._id}/comments/${cid}`);
    assert.strictEqual(await Comment.findById(cid), null);
    assert.strictEqual((await Campground.findById(camp._id)).comments.length, 0);

    // search with array param doesn't crash
    assert.strictEqual((await request(app).get("/campgrounds?search[]=a")).status, 200);

    // deleting a campground also deletes its comments
    await owner.post(`/campgrounds/${camp._id}/comments`).type("form").send({ comment: { text: "bye" } });
    const [orphanId] = (await Campground.findById(camp._id)).comments;
    assert.ok(await Comment.findById(orphanId));
    await owner.delete("/campgrounds/" + camp._id);
    assert.strictEqual(await Campground.findById(camp._id), null);
    assert.strictEqual(await Comment.findById(orphanId), null);
});
