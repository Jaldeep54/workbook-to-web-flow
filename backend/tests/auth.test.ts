import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { RefreshToken } from "../src/models/refresh-token.model.js";
import { REFRESH_REUSE_GRACE_MS } from "../src/services/token.service.js";

import {
  API,
  expectError,
  seedDatabase,
  signIn,
  signInAsAdmin,
  startTestServer,
  stopTestServer,
  type Agent,
} from "./helpers.js";

describe("Authentication", () => {
  let server: Awaited<ReturnType<typeof startTestServer>>;
  let admin: Agent;

  beforeAll(async () => {
    server = await startTestServer();
    await seedDatabase();
    admin = await signInAsAdmin();
  });

  afterAll(stopTestServer);

  it("signs the seeded administrator in and returns their permissions", async () => {
    const response = await request(server)
      .post(`${API}/auth/login`)
      .send({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.accessToken).toBeTruthy();
    expect(response.body.data.user.role.slug).toBe("admin");
    expect(response.body.data.user.permissions).toContain("*:manage");
    // A refresh token must only ever travel in an httpOnly cookie.
    const cookies = String(response.headers["set-cookie"]);
    expect(cookies).toContain("klinzo_refresh_token");
    expect(cookies).toContain("HttpOnly");
  });

  it("never returns the password hash", async () => {
    const response = await admin.get("/auth/me");
    expect(response.status).toBe(200);
    expect(JSON.stringify(response.body)).not.toContain("passwordHash");
    expect(response.body.data.password).toBeUndefined();
  });

  it("rejects a wrong password and an unknown email identically", async () => {
    const wrongPassword = await request(server)
      .post(`${API}/auth/login`)
      .send({ email: process.env.ADMIN_EMAIL, password: "NotThePassword1!" });
    const unknownEmail = await request(server)
      .post(`${API}/auth/login`)
      .send({ email: "nobody@example.com", password: "NotThePassword1!" });

    expectError(wrongPassword, 401, "UNAUTHENTICATED");
    expectError(unknownEmail, 401, "UNAUTHENTICATED");
    expect(wrongPassword.body.error.message).toBe(unknownEmail.body.error.message);
  });

  it("validates the login payload", async () => {
    const response = await request(server)
      .post(`${API}/auth/login`)
      .send({ email: "not-an-email", password: "" });
    expectError(response, 422, "VALIDATION_ERROR");
    expect(response.body.error.details.length).toBeGreaterThan(0);
  });

  it("refuses protected routes without, and with a broken, token", async () => {
    expectError(await request(server).get(`${API}/shops`), 401);
    expectError(
      await request(server).get(`${API}/shops`).set("Authorization", "Bearer not.a.jwt"),
      401,
    );
    expectError(await request(server).get(`${API}/shops`).set("Authorization", "Basic abc"), 401);
  });

  it("rotates refresh tokens and rejects a reused one", async () => {
    const login = await request(server)
      .post(`${API}/auth/login`)
      .send({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
    const cookie = login.headers["set-cookie"];

    const first = await request(server).post(`${API}/auth/refresh`).set("Cookie", cookie);
    expect(first.status).toBe(200);
    expect(first.body.data.accessToken).toBeTruthy();

    // A lost rotation response (reload mid-refresh, two tabs) leaves the
    // browser holding the old cookie; a prompt retry must not sign them out.
    const retry = await request(server).post(`${API}/auth/refresh`).set("Cookie", cookie);
    expect(retry.status).toBe(200);
    const retried = await request(server)
      .post(`${API}/auth/refresh`)
      .set("Cookie", retry.headers["set-cookie"]);
    expect(retried.status).toBe(200);

    // Outside the grace window the rotated-away cookie is a replay and fails.
    await RefreshToken.updateMany(
      { revokedAt: { $ne: null } },
      { $set: { revokedAt: new Date(Date.now() - REFRESH_REUSE_GRACE_MS - 1000) } },
    );
    const replay = await request(server).post(`${API}/auth/refresh`).set("Cookie", cookie);
    expectError(replay, 401);
  });

  it("signs out and clears the refresh cookie", async () => {
    const login = await request(server)
      .post(`${API}/auth/login`)
      .send({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
    const cookie = login.headers["set-cookie"];

    const logout = await request(server).post(`${API}/auth/logout`).set("Cookie", cookie);
    expect(logout.status).toBe(200);
    expectError(await request(server).post(`${API}/auth/refresh`).set("Cookie", cookie), 401);
  });

  it("enforces the password policy and invalidates sessions on change", async () => {
    const email = "password.tester@klinzo.test";
    const roles = await admin.get("/roles");
    const marketing = roles.body.data.find((r: { slug: string }) => r.slug === "marketing");

    await admin
      .post("/users")
      .send({ email, password: "Initial@123", fullName: "Password Tester", role: marketing.id });

    const user = await signIn(email, "Initial@123");

    expectError(
      await user.post("/auth/change-password").send({
        currentPassword: "Initial@123",
        newPassword: "weak",
      }),
      422,
    );
    expectError(
      await user.post("/auth/change-password").send({
        currentPassword: "WrongCurrent@1",
        newPassword: "Stronger@123",
      }),
      400,
    );

    const changed = await user
      .post("/auth/change-password")
      .send({ currentPassword: "Initial@123", newPassword: "Stronger@123" });
    expect(changed.status).toBe(200);

    // The access token issued before the change must stop working at once.
    expectError(await user.get("/auth/me"), 401);
    const reauth = await signIn(email, "Stronger@123");
    expect((await reauth.get("/auth/me")).status).toBe(200);
  });

  it("blocks a deactivated account from using an existing token", async () => {
    const email = "deactivated.user@klinzo.test";
    const roles = await admin.get("/roles");
    const marketing = roles.body.data.find((r: { slug: string }) => r.slug === "marketing");

    const created = await admin
      .post("/users")
      .send({ email, password: "Active@123", fullName: "Soon Inactive", role: marketing.id });
    const user = await signIn(email, "Active@123");
    expect((await user.get("/auth/me")).status).toBe(200);

    await admin.patch(`/users/${created.body.data.id}`).send({ isActive: false });

    expectError(await user.get("/auth/me"), 403);
    expectError(
      await request(server)
        .post(`${API}/auth/login`)
        .send({ email, password: "Active@123" }),
      403,
    );
  });
});

describe("Refresh cookie settings (what keeps a reload signed in)", () => {
  it("treats blank cookie env values as unset instead of false", async () => {
    const { schema } = await import("../src/config/env.js");
    const base = {
      MONGODB_URI: "mongodb://x/y",
      JWT_ACCESS_SECRET: "a".repeat(20),
      JWT_REFRESH_SECRET: "b".repeat(20),
    };
    const blank = schema.parse({ ...base, COOKIE_SECURE: "", COOKIE_DOMAIN: " ", COOKIE_SAMESITE: "" });
    expect(blank.COOKIE_SECURE).toBeUndefined();
    expect(blank.COOKIE_DOMAIN).toBeUndefined();
    expect(blank.COOKIE_SAMESITE).toBeUndefined();

    const set = schema.parse({ ...base, COOKIE_SECURE: "true", COOKIE_SAMESITE: "none" });
    expect(set.COOKIE_SECURE).toBe(true);
    expect(set.COOKIE_SAMESITE).toBe("none");
  });

  it("never issues a SameSite=None cookie without Secure", async () => {
    const { env } = await import("../src/config/env.js");
    const { refreshCookieOptions } = await import("../src/controllers/auth.controller.js");
    const original = { s: env.COOKIE_SAMESITE, c: env.COOKIE_SECURE };
    try {
      env.COOKIE_SAMESITE = "none";
      env.COOKIE_SECURE = false; // the misconfiguration that used to log everyone out on reload
      expect(refreshCookieOptions()).toMatchObject({ sameSite: "none", secure: true, httpOnly: true });

      env.COOKIE_SAMESITE = undefined;
      env.COOKIE_SECURE = undefined;
      expect(refreshCookieOptions().sameSite).toBe("lax"); // test runs outside production
    } finally {
      env.COOKIE_SAMESITE = original.s;
      env.COOKIE_SECURE = original.c;
    }
  });
});
