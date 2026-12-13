const keyPattern = /^(projects|placements|packs|events|sessions)\/[a-zA-Z0-9_./-]{1,180}$/;
const stampPattern = /^\d{16}-[a-f0-9]{16}$/;

function query(app, sql, vars, shape) {
  const rows = arrayOf(new DynamicModel(shape));
  app.db().newQuery(sql).bind(vars).all(rows);
  return rows;
}

function row(app, owner, entity) {
  return query(app, "SELECT stamp,payload FROM revisit_records WHERE owner={:owner} AND entity={:entity}",
    { owner, entity }, { stamp: "", payload: "" })[0];
}

function json(e, value) {
  e.response.header().set("Cache-Control", "private, no-store");
  return e.json(200, value);
}

function validatePayload(entity, payload) {
  let value;
  try { value = JSON.parse(payload); } catch { throw new BadRequestError("Malformed record."); }
  const [store, id, revision] = entity.split("/");
  if (store === "sessions" && entity === "sessions/active" && value === null) return;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new BadRequestError("Invalid record value.");
  if (store === "packs") {
    const manifest = value.pack && value.pack.manifest;
    if (!manifest || value.id !== id + "/" + revision || manifest.pack_id !== id ||
        String(manifest.revision) !== revision || manifest.format_version !== 1 ||
        typeof manifest.title !== "string" || !Array.isArray(manifest.subtopics) || !value.pack.assets) {
      throw new BadRequestError("Invalid study pack record.");
    }
  } else if (revision || value.id !== id) throw new BadRequestError("Record identity does not match.");
  if (store === "projects" && (typeof value.title !== "string" || !value.title.trim())) throw new BadRequestError("Project needs a title.");
  if (store === "placements" && (typeof value.projectId !== "string" || typeof value.subject !== "string" ||
      !Number.isSafeInteger(value.revision) || value.revision < 1)) throw new BadRequestError("Invalid placement.");
  if (store === "events" && (!["missed", "partly", "got"].includes(value.rating) ||
      !["recall", "question"].includes(value.kind) || !Number.isFinite(value.at) ||
      !value.packId || !value.itemId || !value.subtopicId)) throw new BadRequestError("Invalid attempt.");
}

function registration() {
  const mode = $os.getenv("REVISIT_REGISTRATION");
  if (mode === "invite" && $os.getenv("REVISIT_INVITE_CODE").length >= 20) return "invite";
  return mode === "open" ? "open" : "closed";
}

function accountProfile(record) {
  return { id: record.id, email: record.email(), name: record.getString("name") };
}

module.exports = {
  registration,
  register(e) {
    const mode = registration();
    if (mode === "closed") throw new ForbiddenError("Accounts are created by your server admin.");
    const input = new DynamicModel({ email: "", password: "", invite: "" });
    e.bindBody(input);
    if (mode === "invite" && ($security.sha256(input.invite) !== $security.sha256($os.getenv("REVISIT_INVITE_CODE")))) {
      throw new ForbiddenError("That server invite is invalid.");
    }
    if (input.password.length < 12 || input.password.length > 72) throw new BadRequestError("Use a password of 12–72 characters.");
    const record = new Record(e.app.findCollectionByNameOrId("users"));
    record.setEmail(input.email.trim().toLowerCase());
    record.setPassword(input.password);
    e.app.save(record);
    return json(e, { created: true });
  },
  account(e) {
    return json(e, { profile: accountProfile(e.auth) });
  },
  updateAccount(e) {
    const input = new DynamicModel({ field: "", value: "", currentPassword: "" });
    e.bindBody(input);
    if (!["name", "email", "password"].includes(input.field)) throw new BadRequestError("Choose an account field to update.");
    const value = input.field === "password" ? input.value : input.value.trim();
    if (input.field === "name" && value.length > 60) throw new BadRequestError("Use at most 60 characters for your display name.");
    if (input.field === "email" && (!value || value.length > 254)) throw new BadRequestError("Enter a valid email address.");
    if (input.field === "password" && (value.length < 12 || value.length > 72)) throw new BadRequestError("Use a password of 12–72 characters.");
    if (input.field !== "name" && (input.currentPassword.length > 72 || !e.auth.validatePassword(input.currentPassword))) {
      throw new BadRequestError("Your current password is incorrect.");
    }
    let response;
    e.app.runInTransaction(tx => {
      const record = tx.findRecordById("users", e.auth.id);
      if (record.tokenKey() !== e.auth.tokenKey()) throw new UnauthorizedError("Sign in again to update your account.");
      if (input.field === "name") record.set("name", value);
      else if (input.field === "email") {
        if (value.toLowerCase() === record.email()) throw new BadRequestError("Enter a different email address.");
        record.setEmail(value.toLowerCase());
        record.setVerified(false);
        record.refreshTokenKey();
      } else {
        record.setPassword(value);
        record.refreshTokenKey();
      }
      try { tx.save(record); }
      catch (error) {
        if (input.field === "email") throw new BadRequestError("Use a valid email address that is available on this server.");
        throw error;
      }
      response = { profile: accountProfile(record), token: record.newAuthToken() };
    });
    return json(e, response);
  },
  index(e) {
    const after = e.request.url.query().get("after");
    const rows = query(e.app, `SELECT entity,stamp FROM revisit_records
      WHERE owner={:owner} AND entity>{:after} ORDER BY entity LIMIT 501`,
    { owner: e.auth.id, after }, { entity: "", stamp: "" });
    return json(e, { items: rows.slice(0, 500), next: rows.length > 500 ? rows[499].entity : null });
  },
  get(e) {
    const key = e.request.url.query().get("key");
    if (!keyPattern.test(key)) throw new BadRequestError("Invalid record key.");
    const record = row(e.app, e.auth.id, key);
    if (!record) throw new NotFoundError("Record unavailable.");
    return json(e, { key, stamp: record.stamp, payload: record.payload });
  },
  put(e) {
    const input = new DynamicModel({ key: "", stamp: "", payload: "" });
    e.bindBody(input);
    if (!keyPattern.test(input.key) || !stampPattern.test(input.stamp)) throw new BadRequestError("Invalid record key or timestamp.");
    if (Number(input.stamp.slice(0, 16)) > Date.now() + 604800000) throw new BadRequestError("Correct your device clock before syncing.");
    validatePayload(input.key, input.payload);
    const immutable = input.key.startsWith("events/") || input.key.startsWith("packs/");
    let stamp = input.stamp;
    e.app.runInTransaction((tx) => {
      const prior = row(tx, e.auth.id, input.key);
      if (prior && immutable && prior.payload !== input.payload) {
        throw new ApiError(409, "A different record already uses that ID. Pack changes require a new revision.");
      }
      if (prior && (immutable || prior.stamp >= stamp)) { stamp = prior.stamp; return; }
      tx.db().newQuery(`INSERT INTO revisit_records (owner,entity,stamp,payload) VALUES ({:owner},{:key},{:stamp},{:payload})
        ON CONFLICT (owner,entity) DO UPDATE SET stamp=excluded.stamp,payload=excluded.payload`)
        .bind({ owner: e.auth.id, key: input.key, stamp, payload: input.payload }).execute();
    });
    return json(e, { stamp });
  },
  list(e) {
    const rows = query(e.app, `SELECT id,owner,title,author,description,project,entries,updated
      FROM revisit_collections ORDER BY updated DESC,id LIMIT 500`, {},
    { id: "", owner: "", title: "", author: "", description: "", project: "", entries: "", updated: "" });
    return json(e, { items: rows.map(item => ({ id: item.id, mine: item.owner === e.auth.id,
      title: item.title, author: item.author, description: item.description, project: item.project,
      packs: JSON.parse(item.entries), updated: item.updated })) });
  },
  publish(e) {
    const input = new DynamicModel({ id: "", requestId: "", title: "", description: "", project: "", packs: [""], author: "" });
    e.bindBody(input);
    if (!input.title.trim() || input.title.length > 120 || input.description.length > 500 || input.project.length > 120 ||
        input.author.length > 60 || !input.packs.length || input.packs.length > 160 || new Set(input.packs).size !== input.packs.length) {
      throw new BadRequestError("Enter a collection name and select 1–160 packs.");
    }
    if (input.requestId && (input.id || !/^import-[0-9a-f-]{36}$/.test(input.requestId))) {
      throw new BadRequestError("Invalid collection publication request.");
    }
    const id = input.id || input.requestId || $security.randomString(20);
    e.app.runInTransaction(tx => {
      if (input.requestId) {
        const existing = query(tx, "SELECT owner FROM revisit_collections WHERE id={:id}", { id }, { owner: "" })[0];
        if (existing) {
          if (existing.owner !== e.auth.id) throw new NotFoundError("Collection unavailable.");
          return;
        }
      }
      if (input.id && !query(tx, "SELECT id FROM revisit_collections WHERE id={:id} AND owner={:owner}",
        { id, owner: e.auth.id }, { id: "" }).length) throw new NotFoundError("Collection unavailable.");
      const packs = input.packs.map(key => {
        if (!key.startsWith("packs/") || !keyPattern.test(key)) throw new BadRequestError("Invalid pack reference.");
        const record = row(tx, e.auth.id, key);
        if (!record) throw new BadRequestError("Sync this pack before sharing it.");
        const manifest = JSON.parse(record.payload).pack.manifest;
        const placement = row(tx, e.auth.id, "placements/" + manifest.pack_id);
        const placedSubject = placement ? JSON.parse(placement.payload).subject.trim() : "";
        const subject = placedSubject || manifest.subject?.trim() || "General";
        return { key, id: manifest.pack_id, title: manifest.title, subject, revision: manifest.revision,
          subtopics: manifest.subtopics.map(section => section.title) };
      });
      if (new Set(packs.map(pack => pack.id)).size !== packs.length) throw new BadRequestError("Choose one revision of each pack.");
      tx.db().newQuery(`INSERT INTO revisit_collections (id,owner,title,author,description,project,entries,updated)
        VALUES ({:id},{:owner},{:title},{:author},{:description},{:project},{:entries},{:updated})
        ON CONFLICT (id) DO UPDATE SET title=excluded.title,author=excluded.author,description=excluded.description,
        project=excluded.project,entries=excluded.entries,updated=excluded.updated`).bind({
        id, owner: e.auth.id, title: input.title.trim(), author: input.author.trim() || "Revisit member",
        description: input.description.trim(), project: input.project.trim(), entries: JSON.stringify(packs), updated: new Date().toISOString(),
      }).execute();
    });
    return json(e, { id });
  },
  sharedPack(e) {
    const id = e.request.pathValue("id");
    const key = e.request.url.query().get("key");
    const collection = query(e.app, "SELECT owner,entries FROM revisit_collections WHERE id={:id}",
      { id }, { owner: "", entries: "" })[0];
    if (!collection || !JSON.parse(collection.entries).some(pack => pack.key === key)) throw new NotFoundError("Shared pack unavailable.");
    const record = row(e.app, collection.owner, key);
    if (!record) throw new NotFoundError("Shared pack unavailable.");
    return json(e, { pack: JSON.parse(record.payload).pack });
  },
  unpublish(e) {
    e.app.db().newQuery("DELETE FROM revisit_collections WHERE id={:id} AND owner={:owner}")
      .bind({ id: e.request.pathValue("id"), owner: e.auth.id }).execute();
    return json(e, { removed: true });
  },
};
